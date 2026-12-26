-- WortSchatz - Supabase sema kurulumu
-- Firestore karsiliklari: words / dailyStats / records-highscores
-- Tum tablolarda RLS acik: kullanici sadece kendi satirlarini gorur.

-- ============================================================
-- 1) words
-- ============================================================
create table if not exists public.words (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  legacy_id        text,                       -- Firestore doc id (izlenebilirlik icin)
  word             text not null,
  article          text not null default 'none',
  translation      text not null,
  sentence         text not null default '',
  grammar_info     text not null default '',
  category         text[] not null default array['Genel'],
  repetition       integer not null default 0,
  interval         integer not null default 1,
  ease_factor      real    not null default 2.5,
  next_review      timestamptz not null default now(),
  difficulty_level integer not null default 0,
  mistakes         integer not null default 0,
  created_at       timestamptz not null default now()
);

create index if not exists words_user_next_review_idx on public.words (user_id, next_review);
create index if not exists words_user_created_idx     on public.words (user_id, created_at desc);
create index if not exists words_category_idx         on public.words using gin (category);
-- Ayni kelimenin iki kez aktarilmasini engeller (import guvenligi)
create unique index if not exists words_user_legacy_uidx on public.words (user_id, legacy_id) where legacy_id is not null;

-- ============================================================
-- 2) daily_stats  (Firestore: dailyStats/<YYYY-MM-DD>)
-- ============================================================
create table if not exists public.daily_stats (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date           date not null,
  review_count   integer not null default 0,
  practice_count integer not null default 0,
  unique (user_id, date)
);

create index if not exists daily_stats_user_date_idx on public.daily_stats (user_id, date desc);

-- ============================================================
-- 3) highscores  (Firestore: records/highscores -> mod basina satir)
-- ============================================================
create table if not exists public.highscores (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mode       text not null,
  best_score integer not null default 0,
  best_combo integer not null default 0,
  unique (user_id, mode)
);

-- ============================================================
-- 4) RLS - her tabloda, sadece kendi verisi
-- ============================================================
alter table public.words       enable row level security;
alter table public.daily_stats enable row level security;
alter table public.highscores  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['words','daily_stats','highscores'] loop
    execute format('drop policy if exists "own_select" on public.%I', t);
    execute format('drop policy if exists "own_insert" on public.%I', t);
    execute format('drop policy if exists "own_update" on public.%I', t);
    execute format('drop policy if exists "own_delete" on public.%I', t);

    execute format('create policy "own_select" on public.%I for select to authenticated using (auth.uid() = user_id)', t);
    execute format('create policy "own_insert" on public.%I for insert to authenticated with check (auth.uid() = user_id)', t);
    execute format('create policy "own_update" on public.%I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
    execute format('create policy "own_delete" on public.%I for delete to authenticated using (auth.uid() = user_id)', t);
  end loop;
end $$;

-- ============================================================
-- 5) Atomik sayac fonksiyonlari (Firestore increment() karsiligi)
--    security invoker -> RLS gecerli kalir, baskasinin verisine dokunamaz.
-- ============================================================

-- Gunluk istatistik artir (yoksa olustur)
create or replace function public.bump_daily_stat(p_date date, p_review int default 0, p_practice int default 0)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.daily_stats (user_id, date, review_count, practice_count)
  values (auth.uid(), p_date, greatest(p_review, 0), greatest(p_practice, 0))
  on conflict (user_id, date) do update
    set review_count   = public.daily_stats.review_count   + greatest(p_review, 0),
        practice_count = public.daily_stats.practice_count + greatest(p_practice, 0);
$$;

-- Kelime hata sayacini artir/azalt (0'in altina inmez)
create or replace function public.bump_word_mistakes(p_word_id uuid, p_delta int)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.words
     set mistakes = greatest(0, mistakes + p_delta)
   where id = p_word_id;
$$;

-- Rekoru yalnizca daha iyiyse guncelle
create or replace function public.save_highscore(p_mode text, p_score int, p_combo int)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.highscores (user_id, mode, best_score, best_combo)
  values (auth.uid(), p_mode, coalesce(p_score, 0), coalesce(p_combo, 0))
  on conflict (user_id, mode) do update
    set best_score = greatest(public.highscores.best_score, coalesce(p_score, 0)),
        best_combo = greatest(public.highscores.best_combo, coalesce(p_combo, 0));
$$;

-- ============================================================
-- 6) Realtime (WordList / Dashboard / Statistics canli dinleme)
-- ============================================================
do $$
begin
  begin execute 'alter publication supabase_realtime add table public.words';       exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.daily_stats'; exception when duplicate_object then null; end;
  begin execute 'alter publication supabase_realtime add table public.highscores';  exception when duplicate_object then null; end;
end $$;
