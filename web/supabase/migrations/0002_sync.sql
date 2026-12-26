-- WortSchatz 2.0 - synchronisation between the web app and the desktop app
--
-- Run AFTER 0001_init.sql, in the Supabase SQL editor (paste everything, press "Run").
-- It can be run again without harm.
--
-- * Nothing is deleted. New columns, tables and functions are added.
-- * A copy of the current tables is kept first in the hidden schema "ws_private".
-- * The previous web version keeps working while and after this runs.
--
-- How it works: every client (browser, desktop app) sends what changed since it last
-- spoke to the server, and the server merges it in ONE transaction per account:
--   text      field by field; only when both sides changed the same field, the later edit wins
--   schedule  the later review wins
--   counters  only differences are sent and added, so nothing is lost or counted twice
--   deletes   a text edit made elsewhere beats a delete
-- Each batch has an id. A batch that arrives twice (lost connection) is applied once.

begin;

create schema if not exists ws_private;
revoke all on schema ws_private from public, anon;

-- ============================================================
-- 0) Copy of the data as it was before this update
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['words','daily_stats','highscores'] loop
    if to_regclass('ws_private.' || t || '_before_sync') is null then
      execute format('create table ws_private.%I as table public.%I', t || '_before_sync', t);
      execute format('revoke all on ws_private.%I from public, anon, authenticated', t || '_before_sync');
    end if;
  end loop;
end $$;

-- ============================================================
-- 1) New columns
-- ============================================================
create sequence if not exists ws_private.sync_seq;

alter table public.words add column if not exists reviews     integer not null default 0;
alter table public.words add column if not exists lapses      integer not null default 0;
alter table public.words add column if not exists last_review timestamptz;
alter table public.words add column if not exists counted     boolean not null default false;
alter table public.words add column if not exists sync_seq    bigint  not null default 0;
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'words' and column_name = 'edited_at') then
    alter table public.words add column edited_at timestamptz;
    -- old rows never recorded an edit time: the day they were added is the honest value
    update public.words set edited_at = created_at;
    alter table public.words alter column edited_at set default now();
    alter table public.words alter column edited_at set not null;
  end if;
end $$;

alter table public.daily_stats add column if not exists new_words integer not null default 0;
alter table public.daily_stats add column if not exists sync_seq  bigint  not null default 0;
alter table public.highscores  add column if not exists sync_seq  bigint  not null default 0;

update public.words       set sync_seq = nextval('ws_private.sync_seq') where sync_seq = 0;
update public.daily_stats set sync_seq = nextval('ws_private.sync_seq') where sync_seq = 0;
update public.highscores  set sync_seq = nextval('ws_private.sync_seq') where sync_seq = 0;

create index if not exists words_user_seq_idx on public.words (user_id, sync_seq);

-- ============================================================
-- 2) New tables (all with row level security: everyone sees only their own rows)
-- ============================================================

-- what was deleted, so other devices delete it too; `data` is the word's last state, for an
-- edit that arrives later from a device that was offline
create table if not exists public.word_tombstones (
  user_id    uuid not null references auth.users(id) on delete cascade,
  id         uuid not null,
  deleted_at timestamptz not null default now(),
  data       jsonb,
  sync_seq   bigint not null default 0,
  primary key (user_id, id)
);
alter table public.word_tombstones enable row level security;
create index if not exists word_tombstones_seq_idx on public.word_tombstones (user_id, sync_seq);

-- settings shared by all devices (only the review frequency)
create table if not exists public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  srs        jsonb,
  updated_at timestamptz not null default now(),
  sync_seq   bigint not null default 0
);
alter table public.user_settings enable row level security;

-- batches already applied (removed after 180 days)
create table if not exists public.sync_batches (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  batch_id   uuid not null,
  result     jsonb not null default '{}',
  created_at timestamptz not null default now(),
  primary key (user_id, batch_id)
);
alter table public.sync_batches enable row level security;

-- parts of a full upload that is still being sent (removed when it finishes, or after a day)
create table if not exists public.sync_uploads (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  upload_id  uuid not null,
  part       integer not null,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, upload_id, part)
);
alter table public.sync_uploads enable row level security;

-- restore points of an account
create table if not exists public.sync_snapshots (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('auto','manual','safety')),
  words      integer not null default 0,
  data       jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.sync_snapshots enable row level security;
create index if not exists sync_snapshots_user_idx on public.sync_snapshots (user_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['word_tombstones','user_settings','sync_batches','sync_uploads','sync_snapshots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own_select" on public.%I', t);
    execute format('drop policy if exists "own_insert" on public.%I', t);
    execute format('drop policy if exists "own_update" on public.%I', t);
    execute format('drop policy if exists "own_delete" on public.%I', t);
    execute format('create policy "own_select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['words','daily_stats','highscores'] loop
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ============================================================
-- 3) Triggers: every change gets a number, in the order the changes become visible
-- ============================================================

-- One writer per account at a time. Without this a client could read number 8 while
-- number 7 is still being written, and would never see 7.
create or replace function ws_private.lock_account(p_user uuid) returns void
language sql volatile security definer set search_path = pg_catalog
as $$ select pg_advisory_xact_lock(hashtextextended('wortschatz:' || p_user::text, 0)) $$;

create or replace function ws_private.stamp() returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  perform ws_private.lock_account(new.user_id);
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.sync_seq := nextval('ws_private.sync_seq');
  return new;
end $$;

create or replace function ws_private.stamp_word() returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  perform ws_private.lock_account(new.user_id);
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    -- a direct write (previous web version): fill in what it does not know about
    if current_setting('ws.merge', true) is distinct from '1' then
      if (new.word, new.article, new.translation, new.sentence, new.grammar_info, new.category)
         is distinct from (old.word, old.article, old.translation, old.sentence, old.grammar_info, old.category) then
        new.edited_at := now();
      end if;
      if (new.repetition, new.interval, new.next_review) is distinct from (old.repetition, old.interval, old.next_review)
         and new.last_review is not distinct from old.last_review and new.reviews = old.reviews then
        new.last_review := now();
        new.reviews := old.reviews + 1;
        if new.repetition = 0 then new.lapses := least(old.lapses + 1, new.reviews); end if;
      end if;
    end if;
  else
    delete from public.word_tombstones where user_id = new.user_id and id = new.id;
  end if;
  new.sync_seq := nextval('ws_private.sync_seq');
  return new;
end $$;

create or replace function ws_private.bury_word() returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  -- when the whole account is deleted there is nobody left to tell
  if not exists (select 1 from auth.users where id = old.user_id) then return null; end if;
  perform ws_private.lock_account(old.user_id);
  insert into public.word_tombstones (user_id, id, deleted_at, data, sync_seq)
  values (old.user_id, old.id, now(), ws_private.word_json(old), nextval('ws_private.sync_seq'))
  on conflict (user_id, id) do update set deleted_at = excluded.deleted_at, data = excluded.data, sync_seq = excluded.sync_seq;
  return null;
end $$;

drop trigger if exists ws_stamp on public.words;
create trigger ws_stamp before insert or update on public.words for each row execute function ws_private.stamp_word();
drop trigger if exists ws_bury on public.words;
create trigger ws_bury after delete on public.words for each row execute function ws_private.bury_word();
drop trigger if exists ws_stamp on public.daily_stats;
create trigger ws_stamp before insert or update on public.daily_stats for each row execute function ws_private.stamp();
drop trigger if exists ws_stamp on public.highscores;
create trigger ws_stamp before insert or update on public.highscores for each row execute function ws_private.stamp();
drop trigger if exists ws_stamp on public.user_settings;
create trigger ws_stamp before insert or update on public.user_settings for each row execute function ws_private.stamp();

-- ============================================================
-- 4) Small helpers (not reachable from outside)
-- ============================================================

-- times are exchanged as 2026-01-31T12:00:00.000Z
create or replace function ws_private.iso(t timestamptz) returns text
language sql immutable set search_path = pg_catalog
as $$ select to_char(date_trunc('milliseconds', t) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- a client clock that runs ahead must not win every conflict
create or replace function ws_private.past(t text) returns timestamptz
language sql stable set search_path = pg_catalog
as $$ select least(coalesce(nullif(t, '')::timestamptz, 'epoch'::timestamptz), now()) $$;

-- the same word: same article and same letters, ignoring case and extra spaces
create or replace function ws_private.key(p_article text, p_word text) returns text
language sql immutable set search_path = pg_catalog
as $$ select lower(coalesce(p_article, 'none')) || '|' || lower(regexp_replace(btrim(normalize(coalesce(p_word, ''), NFC)), '\s+', ' ', 'g')) $$;

create index if not exists words_user_key_idx on public.words (user_id, ws_private.key(article, word));

create or replace function ws_private.cats(j jsonb) returns text[]
language sql immutable set search_path = pg_catalog
as $$
  select coalesce(nullif(array(
    select x from (select btrim(v) as x, min(o) as o from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]' end) with ordinality as e(v, o) group by btrim(v)) q
    where x <> '' order by o), '{}'), array['Genel'])
$$;

create or replace function ws_private.word_json(w public.words) returns jsonb
language sql stable set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'id', w.id, 'word', w.word, 'article', w.article, 'translation', w.translation, 'sentence', w.sentence,
    'grammarInfo', w.grammar_info, 'category', to_jsonb(w.category), 'repetition', w.repetition, 'interval', w.interval,
    'easeFactor', w.ease_factor, 'nextReview', ws_private.iso(w.next_review), 'difficultyLevel', w.difficulty_level,
    'mistakes', w.mistakes, 'reviews', w.reviews, 'lapses', w.lapses, 'lastReview', ws_private.iso(w.last_review),
    'createdAt', ws_private.iso(w.created_at), 'editedAt', ws_private.iso(w.edited_at), 'counted', w.counted)
$$;

-- a full word sent by a client, checked and cleaned
create or replace function ws_private.word_row(p_user uuid, r jsonb) returns public.words
language plpgsql stable set search_path = pg_catalog
as $$
declare w public.words;
begin
  w.id := (r->>'id')::uuid;
  w.user_id := p_user;
  w.word := btrim(coalesce(r->>'word', ''));
  if w.word = '' then raise exception 'empty word' using errcode = '22023'; end if;
  w.article := case when r->>'article' in ('der','die','das') then r->>'article' else 'none' end;
  w.translation := coalesce(r->>'translation', '');
  w.sentence := coalesce(r->>'sentence', '');
  w.grammar_info := coalesce(r->>'grammarInfo', '');
  w.category := ws_private.cats(r->'category');
  w.repetition := greatest(0, coalesce((r->>'repetition')::int, 0));
  w.interval := least(3650, greatest(0, coalesce((r->>'interval')::int, 1)));
  w.ease_factor := least(5, greatest(1.3, coalesce((r->>'easeFactor')::numeric, 2.5)))::real;
  w.next_review := coalesce((r->>'nextReview')::timestamptz, now());
  w.difficulty_level := least(100, greatest(0, coalesce((r->>'difficultyLevel')::int, 0)));
  w.mistakes := greatest(0, coalesce((r->>'mistakes')::int, 0));
  w.reviews := greatest(0, coalesce((r->>'reviews')::int, 0));
  w.lapses := least(w.reviews, greatest(0, coalesce((r->>'lapses')::int, 0)));
  -- not least(x, now()) alone: that would give a word that was never reviewed today's date
  w.last_review := case when r->>'lastReview' is not null then least((r->>'lastReview')::timestamptz, now()) end;
  w.created_at := coalesce((r->>'createdAt')::timestamptz, now());
  w.edited_at := ws_private.past(coalesce(r->>'editedAt', r->>'createdAt'));
  w.counted := coalesce((r->>'counted')::boolean, false);
  w.sync_seq := 0;
  return w;
end $$;

-- when a word was last answered; words from before this update have no such time,
-- but the next date minus the interval gives it
create or replace function ws_private.answered(w public.words) returns timestamptz
language sql immutable set search_path = pg_catalog
as $$ select coalesce(w.last_review, w.next_review - make_interval(days => w.interval)) $$;

create or replace function ws_private.difficulty(p_old int, p_lapses int, p_reviews int) returns int
language sql immutable set search_path = pg_catalog
as $$ select case when p_reviews > 0 then least(100, greatest(0, round(p_lapses * 100.0 / p_reviews)::int)) else p_old end $$;

-- "a, b" + "b; c" -> "a, b, c": no meaning is lost when the same word was added on two devices
create or replace function ws_private.join_meanings(a text, b text) returns text
language plpgsql immutable set search_path = pg_catalog
as $$
declare piece text; res text := btrim(coalesce(a, ''));
begin
  if res = '' then return btrim(coalesce(b, '')); end if;
  foreach piece in array regexp_split_to_array(coalesce(b, ''), '\s*[,;/]\s*') loop
    if btrim(piece) <> '' and not lower(btrim(piece)) = any (regexp_split_to_array(lower(res), '\s*[,;/]\s*')) then
      res := res || ', ' || btrim(piece);
    end if;
  end loop;
  return res;
end $$;

-- Stores a word under its own id, or under a new one when another account already uses that id
-- (the same desktop data connected to two accounts). Returns the id it got.
create or replace function ws_private.insert_word(w public.words) returns uuid
language plpgsql volatile set search_path = pg_catalog
as $$
declare i int;
begin
  for i in 1..3 loop
    begin
      insert into public.words (id, user_id, word, article, translation, sentence, grammar_info, category, repetition, interval,
          ease_factor, next_review, difficulty_level, mistakes, reviews, lapses, last_review, created_at, edited_at, counted)
      values (w.id, w.user_id, w.word, w.article, w.translation, w.sentence, w.grammar_info, w.category, w.repetition, w.interval,
          w.ease_factor, w.next_review, w.difficulty_level, w.mistakes, w.reviews, w.lapses, w.last_review, w.created_at, w.edited_at, w.counted);
      return w.id;
    exception when unique_violation then
      w.id := gen_random_uuid();
    end;
  end loop;
  raise exception 'could not store the word' using errcode = '22023';
end $$;

-- The same word came in under another id (added on two devices), or accounts are being merged.
create or replace function ws_private.fold_word(p_id uuid, n public.words, p_link boolean) returns void
language plpgsql volatile set search_path = pg_catalog
as $$
declare s public.words; c text[]; newer boolean;
begin
  select * into strict s from public.words where id = p_id;
  newer := n.edited_at > s.edited_at;
  if p_link then
    -- both sides may hold copies of the same history: take the better one, never the sum
    if newer then
      if n.translation <> '' then s.translation := n.translation; end if;
      if n.sentence <> '' then s.sentence := n.sentence; end if;
      if n.grammar_info <> '' then s.grammar_info := n.grammar_info; end if;
      s.word := n.word; s.article := n.article; s.category := n.category;
    end if;
    s.reviews := greatest(s.reviews, n.reviews);
    s.lapses := greatest(s.lapses, n.lapses);
    s.mistakes := greatest(s.mistakes, n.mistakes);
  else
    s.translation := ws_private.join_meanings(s.translation, n.translation);
    select array_agg(x order by o) into c from (
      select x, min(o) as o from unnest(s.category || n.category) with ordinality as u(x, o) group by x) q
      where x <> 'Genel' or s.category || n.category <@ array['Genel'];
    s.category := coalesce(c, array['Genel']);
    s.reviews := s.reviews + n.reviews;
    s.lapses := s.lapses + n.lapses;
    s.mistakes := s.mistakes + n.mistakes;
  end if;
  if s.translation = '' then s.translation := n.translation; end if;
  if s.sentence = '' then s.sentence := n.sentence; end if;
  if s.grammar_info = '' then s.grammar_info := n.grammar_info; end if;
  if ws_private.answered(n) > ws_private.answered(s) then
    s.repetition := n.repetition; s.interval := n.interval; s.ease_factor := n.ease_factor;
    s.next_review := n.next_review; s.last_review := n.last_review; s.difficulty_level := n.difficulty_level;
  end if;
  update public.words set word = s.word, article = s.article, translation = s.translation, sentence = s.sentence, grammar_info = s.grammar_info,
      category = s.category, reviews = s.reviews, lapses = least(s.lapses, s.reviews), mistakes = s.mistakes,
      repetition = s.repetition, interval = s.interval, ease_factor = s.ease_factor, next_review = s.next_review,
      last_review = s.last_review, difficulty_level = ws_private.difficulty(s.difficulty_level, least(s.lapses, s.reviews), s.reviews),
      created_at = least(s.created_at, n.created_at), edited_at = greatest(s.edited_at, n.edited_at)
    where id = p_id;
end $$;

-- One changed word. Returns the id it lives under now (null: it stays deleted).
create or replace function ws_private.merge_word(p_user uuid, c jsonb, p_link boolean) returns uuid
language plpgsql volatile set search_path = pg_catalog
as $$
declare
  n public.words := ws_private.word_row(p_user, c->'row');
  s public.words;
  grave public.word_tombstones;
  twin uuid;
  txt jsonb := case when jsonb_typeof(c->'text') = 'object' then c->'text' end;
  o jsonb := c->'srs'->0;
  d jsonb := coalesce(c->'d', '{}');
  f text; was jsonb; want jsonb; cur jsonb; later boolean; dead boolean := false;
begin
  select * into s from public.words where id = n.id and user_id = p_user;

  if s.id is null and coalesce((c->>'base')::boolean, false) then
    -- deleted elsewhere: a review alone does not bring it back, an edit does (with all it had when it was deleted)
    select * into grave from public.word_tombstones where user_id = p_user and id = n.id;
    if grave.id is not null then
      if txt is null then
        -- the answers are still noted on the deleted word, in case an edit brings it back later
        if grave.data is null then return null; end if;
        s := ws_private.word_row(p_user, grave.data);
        dead := true;
      elsif grave.data is not null then
        perform ws_private.insert_word(ws_private.word_row(p_user, grave.data));
        select * into s from public.words where id = n.id and user_id = p_user;
      end if;
    end if;
  end if;

  if s.id is null then
    if not coalesce((c->>'base')::boolean, false) then
      -- "dup": the client itself already holds this word twice, on purpose
      select id into twin from public.words
        where user_id = p_user and ws_private.key(article, word) = ws_private.key(n.article, n.word)
          and (not coalesce((c->>'dup')::boolean, false) or lower(btrim(translation)) = lower(btrim(n.translation)))
        order by (lower(btrim(translation)) = lower(btrim(n.translation))) desc, created_at, id limit 1;
      if twin is not null then
        perform ws_private.fold_word(twin, n, p_link);
        return twin;
      end if;
    end if;
    return ws_private.insert_word(n);
  end if;

  if not coalesce((c->>'base')::boolean, false) then
    perform ws_private.fold_word(s.id, n, true);
    return s.id;
  end if;

  if txt is not null then
    later := n.edited_at > s.edited_at;
    for f in select jsonb_object_keys(txt) loop
      was := txt->f->0; want := txt->f->1;
      cur := case f when 'word' then to_jsonb(s.word) when 'article' then to_jsonb(s.article) when 'translation' then to_jsonb(s.translation)
                    when 'sentence' then to_jsonb(s.sentence) when 'grammarInfo' then to_jsonb(s.grammar_info)
                    when 'category' then to_jsonb(s.category) end;
      continue when cur is null or cur = want or not (cur = was or later);
      case f
        when 'word' then s.word := n.word;
        when 'article' then s.article := n.article;
        when 'translation' then s.translation := n.translation;
        when 'sentence' then s.sentence := n.sentence;
        when 'grammarInfo' then s.grammar_info := n.grammar_info;
        when 'category' then s.category := n.category;
        else null;
      end case;
      s.edited_at := greatest(s.edited_at, n.edited_at);
    end loop;
  end if;

  if jsonb_typeof(o) = 'object' then
    if (s.repetition = (o->>'repetition')::int and s.interval = (o->>'interval')::int
        and s.ease_factor = (o->>'easeFactor')::real and ws_private.iso(s.next_review) = o->>'nextReview'
        and ws_private.iso(s.last_review) is not distinct from o->>'lastReview')
       or coalesce(n.last_review, 'epoch') > coalesce(s.last_review, 'epoch') then
      s.repetition := n.repetition; s.interval := n.interval; s.ease_factor := n.ease_factor;
      s.next_review := n.next_review; s.last_review := n.last_review; s.difficulty_level := n.difficulty_level;
    end if;
  end if;

  s.reviews := greatest(0, s.reviews + coalesce((d->>'reviews')::int, 0));
  s.lapses := least(s.reviews, greatest(0, s.lapses + coalesce((d->>'lapses')::int, 0)));
  s.mistakes := greatest(0, s.mistakes + coalesce((d->>'mistakes')::int, 0));

  if dead then
    s.difficulty_level := ws_private.difficulty(s.difficulty_level, s.lapses, s.reviews);
    update public.word_tombstones set data = ws_private.word_json(s) where user_id = p_user and id = n.id;
    return null;
  end if;

  update public.words set word = s.word, article = s.article, translation = s.translation, sentence = s.sentence, grammar_info = s.grammar_info,
      category = s.category, repetition = s.repetition, interval = s.interval, ease_factor = s.ease_factor, next_review = s.next_review,
      last_review = s.last_review, reviews = s.reviews, lapses = s.lapses, mistakes = s.mistakes,
      difficulty_level = ws_private.difficulty(s.difficulty_level, s.lapses, s.reviews), edited_at = s.edited_at
    where id = s.id;

  -- it came back from the dead, but the same word was added again meanwhile: keep one
  if grave.id is not null then
    select id into twin from public.words
      where user_id = p_user and id <> s.id and ws_private.key(article, word) = ws_private.key(s.article, s.word) order by created_at, id limit 1;
    if twin is not null then
      select * into s from public.words where id = s.id;
      delete from public.words where id = s.id;
      perform ws_private.fold_word(twin, s, false);
      return twin;
    end if;
  end if;
  return s.id;
end $$;

-- everything of one account, as one document
create or replace function ws_private.everything(p_user uuid) returns jsonb
language sql stable set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'words', coalesce((select jsonb_agg(ws_private.word_json(w) order by w.created_at, w.id) from public.words w where w.user_id = p_user), '[]'),
    'stats', coalesce((select jsonb_agg(jsonb_build_object('date', date, 'reviewCount', review_count, 'practiceCount', practice_count, 'newWords', new_words) order by date)
               from public.daily_stats where user_id = p_user), '[]'),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('mode', mode, 'bestScore', best_score, 'bestCombo', best_combo) order by mode)
               from public.highscores where user_id = p_user), '[]'),
    'srs', (select srs from public.user_settings where user_id = p_user))
$$;

create or replace function ws_private.snapshot(p_user uuid, p_kind text) returns uuid
language plpgsql volatile set search_path = pg_catalog
as $$
declare n int; new_id uuid; keep int := case p_kind when 'auto' then 7 else 5 end;
begin
  select count(*) into n from public.words where user_id = p_user;
  if n = 0 and p_kind <> 'manual' then return null; end if;
  insert into public.sync_snapshots (user_id, kind, words, data) values (p_user, p_kind, n, ws_private.everything(p_user)) returning id into new_id;
  delete from public.sync_snapshots where user_id = p_user and kind = p_kind and id not in (
    select id from public.sync_snapshots where user_id = p_user and kind = p_kind order by created_at desc, id = new_id desc limit keep);
  return new_id;
end $$;

-- makes the account exactly equal to a document; returns the ids that had to change
create or replace function ws_private.replace_all(p_user uuid, doc jsonb) returns jsonb
language plpgsql volatile set search_path = pg_catalog
as $$
declare r jsonb; n public.words; got uuid; moved jsonb := '[]';
begin
  perform set_config('ws.merge', '1', true);
  delete from public.words where user_id = p_user
    and id not in (select (e->>'id')::uuid from jsonb_array_elements(coalesce(doc->'words', '[]')) e);
  for r in select value from jsonb_array_elements(coalesce(doc->'words', '[]')) loop
    n := ws_private.word_row(p_user, r);
    update public.words set word = n.word, article = n.article, translation = n.translation, sentence = n.sentence, grammar_info = n.grammar_info,
        category = n.category, repetition = n.repetition, interval = n.interval, ease_factor = n.ease_factor, next_review = n.next_review,
        difficulty_level = n.difficulty_level, mistakes = n.mistakes, reviews = n.reviews, lapses = n.lapses, last_review = n.last_review,
        created_at = n.created_at, edited_at = n.edited_at, counted = n.counted
      where id = n.id and user_id = p_user;
    if not found then
      got := ws_private.insert_word(n);
      if got <> n.id then moved := moved || jsonb_build_object('from', n.id, 'to', got); end if;
    end if;
  end loop;
  -- rows of statistics are never removed, only set to 0: other devices would not hear of a missing row
  update public.daily_stats set review_count = 0, practice_count = 0, new_words = 0 where user_id = p_user
    and date not in (select (e->>'date')::date from jsonb_array_elements(coalesce(doc->'stats', '[]')) e);
  insert into public.daily_stats (user_id, date, review_count, practice_count, new_words)
    select p_user, (e->>'date')::date, greatest(0, max((e->>'reviewCount')::int)), greatest(0, max((e->>'practiceCount')::int)), greatest(0, max(coalesce((e->>'newWords')::int, 0)))
      from jsonb_array_elements(coalesce(doc->'stats', '[]')) e group by 2
    on conflict (user_id, date) do update set review_count = excluded.review_count, practice_count = excluded.practice_count, new_words = excluded.new_words;
  update public.highscores set best_score = 0, best_combo = 0 where user_id = p_user
    and mode not in (select e->>'mode' from jsonb_array_elements(coalesce(doc->'scores', '[]')) e);
  insert into public.highscores (user_id, mode, best_score, best_combo)
    select p_user, e->>'mode', greatest(0, max((e->>'bestScore')::int)), greatest(0, max((e->>'bestCombo')::int))
      from jsonb_array_elements(coalesce(doc->'scores', '[]')) e group by 2
    on conflict (user_id, mode) do update set best_score = excluded.best_score, best_combo = excluded.best_combo;
  if jsonb_typeof(doc->'srs') = 'object' then
    insert into public.user_settings (user_id, srs, updated_at) values (p_user, doc->'srs', now())
      on conflict (user_id) do update set srs = excluded.srs, updated_at = excluded.updated_at;
  end if;
  perform set_config('ws.merge', '', true);
  return moved;
end $$;

-- ============================================================
-- 5) What the apps call
-- ============================================================

create or replace function public.ws_info() returns jsonb
language sql stable security invoker set search_path = pg_catalog
as $$
  select jsonb_build_object('version', 2, 'uid', auth.uid(), 'now', ws_private.iso(now()),
    'words', (select count(*) from public.words where user_id = auth.uid()),
    'days', (select count(*) from public.daily_stats where user_id = auth.uid() and review_count + practice_count + new_words > 0))
$$;

-- Send changes and get everything new. See the description at the top.
create or replace function public.ws_sync(p jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
declare
  u uuid := auth.uid();
  v_batch uuid := nullif(p->>'batch', '')::uuid;
  v_link boolean := coalesce((p->>'link')::boolean, false);
  v_cursor bigint := coalesce((p->>'cursor')::bigint, 0);
  v_limit int := least(1000, greatest(1, coalesce((p->>'limit')::int, 500)));
  v_words jsonb := coalesce(p->'words', '[]');
  v_deletes jsonb := coalesce(p->'deletes', '[]');
  v_set jsonb := case when jsonb_typeof(p->'settings') = 'object' then p->'settings' end;
  v_result jsonb;
  v_moved jsonb := '[]';
  v_rejected jsonb := '[]';
  c jsonb; got uuid; ids uuid[] := '{}'; again boolean := false;
  out_words jsonb; out_gone jsonb; w_n int; g_n int; w_last bigint; g_last bigint; upto bigint; more boolean := false; top bigint;
begin
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if jsonb_array_length(v_words) > 1000 or jsonb_array_length(v_deletes) > 20000 then
    raise exception 'batch too large' using errcode = '54000';
  end if;
  perform ws_private.lock_account(u);

  if v_batch is not null then
    select result into v_result from public.sync_batches where user_id = u and batch_id = v_batch;
    again := found;
    if again then
      v_moved := coalesce(v_result->'moved', '[]');
      v_rejected := coalesce(v_result->'rejected', '[]');
    else
      -- a restore point before a big delete, and otherwise one a day
      if jsonb_array_length(v_deletes) >= 20 then
        perform ws_private.snapshot(u, 'safety');
      elsif not exists (select 1 from public.sync_snapshots where user_id = u and kind = 'auto' and created_at > now() - interval '20 hours') then
        perform ws_private.snapshot(u, 'auto');
      end if;
      perform set_config('ws.merge', '1', true);

      for c in select value from jsonb_array_elements(v_words) loop
        begin
          got := ws_private.merge_word(u, c, v_link);
          if got is not null and got <> (c->'row'->>'id')::uuid then
            v_moved := v_moved || jsonb_build_object('from', c->'row'->>'id', 'to', got);
          end if;
        exception when data_exception or integrity_constraint_violation then
          -- one unreadable word must not stop all the others
          v_rejected := v_rejected || jsonb_build_object('id', c->'row'->>'id', 'error', sqlerrm);
        end;
      end loop;

      delete from public.words w using jsonb_array_elements(v_deletes) e
        where w.user_id = u and w.id = (e->>'id')::uuid
          and date_trunc('milliseconds', w.edited_at) <= coalesce((e->>'editedAt')::timestamptz, 'infinity');

      insert into public.daily_stats (user_id, date)
        select distinct u, (e->>'date')::date from jsonb_array_elements(coalesce(p->'stats', '[]')) e
        on conflict (user_id, date) do nothing;
      update public.daily_stats t set
          review_count   = case when e.l then greatest(t.review_count, e.r) else greatest(0, t.review_count + e.r) end,
          practice_count = case when e.l then greatest(t.practice_count, e.p) else greatest(0, t.practice_count + e.p) end,
          new_words      = case when e.l then greatest(t.new_words, e.n) else greatest(0, t.new_words + e.n) end
        from (select (x->>'date')::date as date, sum(coalesce((x->>'r')::int, 0))::int as r, sum(coalesce((x->>'p')::int, 0))::int as p,
                     sum(coalesce((x->>'n')::int, 0))::int as n,
                     bool_or(coalesce((x->>'l')::boolean, false)) as l from jsonb_array_elements(coalesce(p->'stats', '[]')) x group by 1) e
        where t.user_id = u and t.date = e.date;

      insert into public.highscores as t (user_id, mode, best_score, best_combo)
        select u, e->>'mode', greatest(0, (e->>'score')::int), greatest(0, (e->>'combo')::int) from jsonb_array_elements(coalesce(p->'scores', '[]')) e
        on conflict (user_id, mode) do update
          set best_score = greatest(t.best_score, excluded.best_score), best_combo = greatest(t.best_combo, excluded.best_combo);

      if v_set is not null then
        insert into public.user_settings as t (user_id, srs, updated_at) values (u, v_set->'new', ws_private.past(v_set->>'at'))
          on conflict (user_id) do update set srs = excluded.srs, updated_at = excluded.updated_at
            where t.srs is null or t.srs is not distinct from v_set->'old' or excluded.updated_at > t.updated_at;
      end if;

      perform set_config('ws.merge', '', true);
      insert into public.sync_batches (user_id, batch_id, result) values (u, v_batch, jsonb_build_object('moved', v_moved, 'rejected', v_rejected));
      delete from public.sync_batches where user_id = u and created_at < now() - interval '180 days';
    end if;

    -- the client always gets the final state of what it sent
    select coalesce(array_agg(distinct coalesce((m->>'to')::uuid, x.id)), '{}') into ids
      from (select nullif(e->'row'->>'id', '')::uuid as id from jsonb_array_elements(v_words) e
              where not v_rejected @> jsonb_build_array(jsonb_build_object('id', e->'row'->>'id'))
            union select (e->>'id')::uuid from jsonb_array_elements(v_deletes) e) x
      left join jsonb_array_elements(v_moved) m on (m->>'from')::uuid = x.id;
  end if;

  -- everything newer than the cursor, one page at a time
  select count(*), max(sync_seq) into w_n, w_last from
    (select sync_seq from public.words where user_id = u and sync_seq > v_cursor order by sync_seq limit v_limit) q;
  select count(*), max(sync_seq) into g_n, g_last from
    (select sync_seq from public.word_tombstones where user_id = u and sync_seq > v_cursor order by sync_seq limit v_limit) q;
  upto := 9223372036854775807;
  if w_n = v_limit then upto := least(upto, w_last); more := true; end if;
  if g_n = v_limit then upto := least(upto, g_last); more := true; end if;

  select coalesce(jsonb_agg(ws_private.word_json(w) order by w.sync_seq), '[]') into out_words
    from public.words w where w.user_id = u and ((w.sync_seq > v_cursor and w.sync_seq <= upto) or w.id = any (ids));
  select coalesce(jsonb_agg(g.id), '[]') into out_gone from (
    select id from public.word_tombstones where user_id = u and sync_seq > v_cursor and sync_seq <= upto
    union select x from unnest(ids) x where not exists (select 1 from public.words w where w.user_id = u and w.id = x)) g;

  if more then
    top := upto;
  else
    select greatest(v_cursor,
      (select max(sync_seq) from public.words where user_id = u), (select max(sync_seq) from public.word_tombstones where user_id = u),
      (select max(sync_seq) from public.daily_stats where user_id = u), (select max(sync_seq) from public.highscores where user_id = u),
      (select max(sync_seq) from public.user_settings where user_id = u)) into top;
  end if;

  return jsonb_build_object('v', 2, 'uid', u, 'now', ws_private.iso(now()), 'again', again,
    'words', out_words, 'gone', out_gone, 'moved', v_moved, 'rejected', v_rejected,
    'stats', coalesce((select jsonb_agg(jsonb_build_object('date', date, 'reviewCount', review_count, 'practiceCount', practice_count, 'newWords', new_words))
       from public.daily_stats where user_id = u and (sync_seq > v_cursor
         or date in (select (e->>'date')::date from jsonb_array_elements(coalesce(p->'stats', '[]')) e))), '[]'),
    'scores', coalesce((select jsonb_agg(jsonb_build_object('mode', mode, 'bestScore', best_score, 'bestCombo', best_combo))
       from public.highscores where user_id = u and (sync_seq > v_cursor
         or mode in (select e->>'mode' from jsonb_array_elements(coalesce(p->'scores', '[]')) e))), '[]'),
    'settings', (select jsonb_build_object('srs', srs) from public.user_settings where user_id = u and (sync_seq > v_cursor or v_set is not null)),
    'cursor', top, 'more', more);
end $$;

-- A full replacement is sent in parts and takes effect all at once, or not at all.
create or replace function public.ws_upload(p_upload uuid, p_part int, p_data jsonb) returns void
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if p_part < 0 or p_part > 1000 then raise exception 'too many parts' using errcode = '54000'; end if;
  delete from public.sync_uploads where user_id = auth.uid() and created_at < now() - interval '1 day';
  insert into public.sync_uploads (user_id, upload_id, part, data) values (auth.uid(), p_upload, p_part, p_data)
    on conflict (user_id, upload_id, part) do update set data = excluded.data;
end $$;

create or replace function public.ws_replace(p_upload uuid, p_parts int) returns jsonb
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
declare u uuid := auth.uid(); doc jsonb; res jsonb;
begin
  if u is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform ws_private.lock_account(u);
  select result into res from public.sync_batches where user_id = u and batch_id = p_upload;
  if found then return res; end if;
  if (select count(*) from public.sync_uploads where user_id = u and upload_id = p_upload and part < p_parts) <> p_parts then
    raise exception 'upload is not complete' using errcode = '22023';
  end if;
  select jsonb_build_object(
      'words',  coalesce((select jsonb_agg(e) from public.sync_uploads s, jsonb_array_elements(coalesce(s.data->'words', '[]')) e where s.user_id = u and s.upload_id = p_upload), '[]'),
      'stats',  coalesce((select jsonb_agg(e) from public.sync_uploads s, jsonb_array_elements(coalesce(s.data->'stats', '[]')) e where s.user_id = u and s.upload_id = p_upload), '[]'),
      'scores', coalesce((select jsonb_agg(e) from public.sync_uploads s, jsonb_array_elements(coalesce(s.data->'scores', '[]')) e where s.user_id = u and s.upload_id = p_upload), '[]'),
      'srs',    (select s.data->'srs' from public.sync_uploads s where s.user_id = u and s.upload_id = p_upload and jsonb_typeof(s.data->'srs') = 'object' limit 1))
    into doc;
  perform ws_private.snapshot(u, 'safety');
  res := jsonb_build_object('moved', ws_private.replace_all(u, doc), 'words', jsonb_array_length(doc->'words'));
  delete from public.sync_uploads where user_id = u and upload_id = p_upload;
  insert into public.sync_batches (user_id, batch_id, result) values (u, p_upload, res);
  return res;
end $$;

create or replace function public.ws_snapshots() returns jsonb
language sql stable security invoker set search_path = pg_catalog
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'words', words, 'size', pg_column_size(data), 'created', ws_private.iso(created_at)) order by created_at desc), '[]')
    from public.sync_snapshots where user_id = auth.uid()
$$;

create or replace function public.ws_snapshot_now() returns uuid
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform ws_private.lock_account(auth.uid());
  return ws_private.snapshot(auth.uid(), 'manual');
end $$;

create or replace function public.ws_snapshot_restore(p_id uuid) returns void
language plpgsql volatile security invoker set search_path = pg_catalog
as $$
declare doc jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform ws_private.lock_account(auth.uid());
  select data into doc from public.sync_snapshots where id = p_id and user_id = auth.uid();
  if doc is null then raise exception 'restore point not found' using errcode = '22023'; end if;
  perform ws_private.snapshot(auth.uid(), 'safety');
  perform ws_private.replace_all(auth.uid(), doc);
end $$;

create or replace function public.ws_snapshot_delete(p_id uuid) returns void
language sql volatile security invoker set search_path = pg_catalog
as $$ delete from public.sync_snapshots where id = p_id and user_id = auth.uid() $$;

-- ============================================================
-- 6) Who may call what: signed-in users only
-- ============================================================
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and p.proname like 'ws\_%') or n.nspname = 'ws_private' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('bump_daily_stat','bump_word_mistakes','save_highscore') loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant usage on schema ws_private to authenticated;

commit;

-- tells the API that there are new functions
notify pgrst, 'reload schema';

select 'WortSchatz sync is ready' as result,
       (select count(*) from public.words) as words,
       (select count(*) from ws_private.words_before_sync) as words_in_backup;
