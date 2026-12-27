<script lang="ts">
  import { tick } from "svelte";
  /* Statistics: one overview strip, then activity, then the words themselves.
     Every count that names a group of words opens that group on the Words page. */
  import { Flame, Trophy, Search, Tags, Award, X, ArrowRight, Dumbbell, Play, ChevronRight } from "@lucide/svelte";
  import Donut from "../components/Donut.svelte";
  import Bars from "../components/Bars.svelte";
  import Heatmap from "../components/Heatmap.svelte";
  import Ring from "../components/Ring.svelte";
  import { app, go } from "../lib/store.svelte";
  import { t, fmtNum, fmtDate, i18n, catName, relDay, localDate } from "../lib/i18n/index.svelte";
  import { addDays, localDay, bestStreak, fullWord } from "../lib/util";
  import { isLearned, learnPercent } from "../lib/srs";
  import { searchWords } from "../lib/search";
  import type { Article } from "../lib/types";

  type Status = "new" | "learning" | "learned" | "due" | "hard";
  const PERIODS = [7, 30, 90];
  let period = $state(30);

  const total = $derived(app.words.length);
  const learning = $derived(total - app.learnedCount - app.newCount);
  const learnedPct = $derived(total ? Math.round((app.learnedCount / total) * 100) : 0);
  const arts = $derived.by(() => {
    const c = { der: 0, die: 0, das: 0, none: 0 };
    for (const w of app.words) c[w.article]++;
    return c;
  });

  function openWords(f: { article?: Article; cat?: string; status?: Status }) {
    app.wordsFilter = f;
    go("words");
  }

  /* ---- activity over the chosen period */
  const byDay = $derived(new Map(app.stats.map((s) => [s.date, s])));
  // an open page moves on at midnight; the text changes only then, so nothing is counted again every minute
  const today = $derived(localDay(new Date(app.now)));
  const now = $derived(new Date(today + "T12:00:00"));
  const days = $derived(
    Array.from({ length: period }, (_, i) => {
      const d = addDays(now, i - (period - 1));
      const s = byDay.get(localDay(d));
      return { d, r: s?.reviewCount ?? 0, p: s?.practiceCount ?? 0 };
    }),
  );
  const step = $derived(period <= 7 ? 1 : period <= 30 ? 5 : 15);
  const bars = $derived(
    days.map((x, i) => ({
      label: period <= 7
        ? localDate(x.d, { weekday: "short" })
        : (period - 1 - i) % step === 0 ? localDate(x.d, { day: "numeric", month: "short" }) : "",
      values: [x.r, x.p],
      title: `${fmtDate(x.d, { weekday: "short", day: "numeric", month: "short" })} · ${t("sx.reviews")} ${x.r} · ${t("sx.practice")} ${x.p}`,
    })),
  );
  const sumR = $derived(days.reduce((a, x) => a + x.r, 0));
  const sumP = $derived(days.reduce((a, x) => a + x.p, 0));
  const active = $derived(days.filter((x) => x.r + x.p > 0).length);
  const avg = $derived(Math.round((sumR + sumP) / period));
  const heat = $derived(new Map(app.stats.map((s) => [s.date, s.reviewCount + s.practiceCount])));
  /* as many weeks as fit the card: more history on a wide window */
  let heatW = $state(800);
  const weeks = $derived(Math.max(12, Math.min(53, Math.floor((heatW - 100) / 16))));
  const heatFrom = $derived(fmtDate(addDays(now, -(weeks * 7 - 1)), { day: "numeric", month: "short", year: "numeric" }));

  /* ---- what is coming */
  const forecast = $derived.by(() => {
    const counts = new Array(7).fill(0);
    const today0 = new Date(now);
    today0.setHours(0, 0, 0, 0);
    for (const w of app.words) {
      // calendar days (rounded), so a clock change week never moves a word to the wrong day
      const d = new Date(w.nextReview);
      d.setHours(0, 0, 0, 0);
      const diff = Math.round((d.getTime() - today0.getTime()) / 86_400_000);
      if (diff <= 6) counts[Math.max(0, diff)]++;
    }
    return counts.map((n, i) => ({
      label: i === 0 ? t("time.today") : localDate(addDays(now, i), { weekday: "short" }),
      values: [n],
      title: `${i === 0 ? t("time.today") : fmtDate(addDays(now, i), { weekday: "long", day: "numeric", month: "short" })}: ${n}`,
    }));
  });

  /* ---- the words */
  const cats = $derived.by(() => {
    const m = new Map<string, { n: number; learned: number }>();
    for (const w of app.words)
      for (const c of w.category) {
        const e = m.get(c) ?? { n: 0, learned: 0 };
        e.n++;
        if (isLearned(w)) e.learned++;
        m.set(c, e);
      }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  });
  const hardest = $derived([...app.words].filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes).slice(0, 7));

  const MODES = ["classic", "time_attack", "quiz", "match", "ai_practice"];
  function badge(mode: string, score: number) {
    const [a, b, c] = mode === "time_attack" ? [10, 20, 35] : [100, 200, 300];
    if (score >= c) return { key: "legend", cls: "violet" };
    if (score >= b) return { key: "master", cls: "info" };
    if (score >= a) return { key: "rookie", cls: "ok" };
    return null;
  }

  /* ---- word report */
  let q = $state("");
  let picked = $state<string | null>(null);
  const results = $derived(q.trim() ? searchWords(app.words, q).slice(0, 6) : []);
  const pw = $derived(picked ? app.words.find((w) => w.id === picked) ?? null : null);
  const diffIdx = $derived(pw?.reviews ? pw.difficultyLevel : 0);
  const diffKey = $derived(!pw?.reviews ? "none" : diffIdx < 25 ? "easy" : diffIdx < 55 ? "medium" : "hard");
  function report(id: string) {
    picked = id;
    q = "";
    tick().then(() => document.getElementById("report")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }
</script>

<div class="page">
  <div class="page-inner stats-inner">
    <div class="page-head anim-up">
      <div>
        <div class="page-title">{t("sx.title")}</div>
        <div class="page-sub">{t("sx.sub")}</div>
      </div>
    </div>

    <!-- overview: four numbers in one strip -->
    <section class="strip card anim-up" data-tour="stats-strip">
      <button class="cell" onclick={() => go("words")}>
        <span class="k">{t("sx.k.words")}</span>
        <b class="tabular">{fmtNum(total)}</b>
        <span class="s">{t("sx.k.added", { n: app.today.newWords })}</span>
      </button>
      <button class="cell" onclick={() => openWords({ status: "learned" })}>
        <span class="k">{t("stat.learned")}</span>
        <b class="tabular">{fmtNum(app.learnedCount)}</b>
        <span class="s">{t("sx.k.learnedPct", { p: learnedPct })}</span>
      </button>
      <div class="cell">
        <span class="k">{t("today.streak")}</span>
        <b class="tabular"><Flame class={app.streak ? "lit" : ""} />{t("today.days", { n: app.streak })}</b>
        <span class="s">{t("today.best", { n: Math.max(app.streak, bestStreak(app.stats)) })}</span>
      </div>
      <div class="cell">
        <span class="k">{t("sx.today")}</span>
        <b class="tabular">{app.todayAnswers}<small> / {app.goal}</small></b>
        <span class="s ellipsis">{t("sx.reviews")} {app.today.reviewCount} · {t("sx.practice")} {app.today.practiceCount}</span>
      </div>
    </section>

    <!-- activity -->
    <section class="card card-pad anim-up">
      <div class="card-head">
        <span class="card-title">{t("sx.activity")}</span>
        <div class="seg">{#each PERIODS as p (p)}<button class:on={period === p} onclick={() => (period = p)}>{t("today.days", { n: p })}</button>{/each}</div>
      </div>
      <div class="sums">
        <div><span>{t("sx.k.answers", { d: period })}</span><b class="tabular">{fmtNum(sumR + sumP)}</b><em>{t("sx.k.avg", { n: avg })}</em></div>
        <div><span><i class="sw" style="background:var(--accent)"></i>{t("sx.reviews")}</span><b class="tabular">{fmtNum(sumR)}</b></div>
        <div><span><i class="sw" style="background:var(--violet)"></i>{t("sx.practice")}</span><b class="tabular">{fmtNum(sumP)}</b></div>
        <div><span>{t("sx.k.active")}</span><b class="tabular">{t("sx.k.activeOf", { n: active, d: period })}</b></div>
      </div>
      <Bars data={bars} height={140} highlightLast />
    </section>

    <div class="two">
      <section class="card card-pad anim-up">
        <div class="card-head"><span class="card-title">{t("sx.status")}</span></div>
        <div class="dn">
          <Donut size={120} stroke={14} parts={[
            { value: app.learnedCount, color: "var(--sage)", label: t("stat.learned") },
            { value: learning, color: "var(--accent)", label: t("stat.learning") },
            { value: app.newCount, color: "var(--text-muted)", label: t("stat.new") },
          ]}>
            <strong class="big tabular">{learnedPct}%</strong>
          </Donut>
          <div class="lg">
            {#each [["learned", "var(--sage)", t("stat.learned"), app.learnedCount], ["learning", "var(--accent)", t("stat.learning"), learning], ["new", "var(--text-muted)", t("stat.new"), app.newCount], ["due", "var(--amber)", t("stat.due"), app.due.length]] as [st, color, label, n] (st)}
              <button class="lrow" onclick={() => openWords({ status: st as Status })}>
                <i style="background:{color}"></i><span class="grow">{label}</span><b class="tabular">{n}</b><ChevronRight class="chev" />
              </button>
            {/each}
          </div>
        </div>
      </section>

      <section class="card card-pad anim-up">
        <div class="card-head">
          <span class="card-title">{t("sx.forecast")}</span>
          {#if app.due.length}<button class="btn btn-sm" onclick={() => go("review")}><Play />{t("today.due.start")}</button>{/if}
        </div>
        <Bars data={forecast} height={104} colors={["var(--amber)"]} />
        <p class="hint">{app.due.length ? t("sx.dueToday", { n: app.due.length }) : t("sx.forecastHint")}</p>
      </section>
    </div>

    <section class="card card-pad anim-up heatcard" data-tour="stats-heat" bind:clientWidth={heatW}>
      <div class="card-head"><span class="card-title">{t("sx.heat")}</span><span class="hint">{heatFrom} – {t("time.today")}</span></div>
      <Heatmap counts={heat} {weeks} {today} />
    </section>

    <div class="two">
      <section class="card card-pad anim-up">
        <div class="card-head"><span class="card-title"><Tags />{t("sx.cats")}</span></div>
        <div class="list">
          {#each cats as [c, v] (c)}
            {@const pct = Math.round((v.learned / v.n) * 100)}
            <button class="cr" onclick={() => openWords({ cat: c })}>
              <span class="ellipsis cn">{catName(c)}</span>
              <div class="bar grow"><i style="width:{pct}%;background:var(--sage)"></i></div>
              <span class="tabular muted cv">{v.learned}/{v.n}</span>
              <ChevronRight class="chev" />
            </button>
          {/each}
        </div>
      </section>

      <section class="card card-pad anim-up">
        <div class="card-head"><span class="card-title">{t("sx.articles")}</span></div>
        <div class="dn">
          <Donut size={120} stroke={14} parts={[
            { value: arts.der, color: "var(--der)", label: "der" },
            { value: arts.die, color: "var(--die)", label: "die" },
            { value: arts.das, color: "var(--das)", label: "das" },
            { value: arts.none, color: "var(--none)", label: t("w.none") },
          ]}>
            <strong class="big tabular">{fmtNum(total)}</strong>
          </Donut>
          <div class="lg">
            {#each [["der", "der"], ["die", "die"], ["das", "das"], ["none", t("w.none")]] as [a, label] (a)}
              <button class="lrow" onclick={() => openWords({ article: a as Article })}>
                <i style="background:var(--{a})"></i><span class="grow">{label}</span><b class="tabular">{arts[a as Article]}</b><ChevronRight class="chev" />
              </button>
            {/each}
          </div>
        </div>
      </section>
    </div>

    <div class="two">
      <section class="card card-pad anim-up">
        <div class="card-head">
          <span class="card-title">{t("today.hardest")}</span>
          {#if hardest.length}
            <button class="btn btn-sm" onclick={() => { app.practiceFocus = hardest.map((w) => w.id); go("practice"); }}><Dumbbell />{t("rv.done.practice")}</button>
          {/if}
        </div>
        {#if hardest.length}
          <div class="list">
            {#each hardest as w (w.id)}
              <button class="hw" onclick={() => report(w.id)}>
                <span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span>
                <span class="ellipsis grow"><b>{w.word}</b> <span class="muted">{w.translation}</span></span>
                <span class="badge bad">{t("sx.mistakesN", { n: w.mistakes })}</span>
              </button>
            {/each}
          </div>
        {:else}
          <p class="hint">{t("sx.noHard")}</p>
        {/if}
      </section>

      <section class="card card-pad anim-up">
        <div class="card-head"><span class="card-title"><Trophy />{t("sx.records")}</span></div>
        <div class="list">
          {#each MODES as m (m)}
            {@const h = app.highscores.find((x) => x.mode === m)}
            {@const b = h ? badge(m, h.bestScore) : null}
            <div class="rc">
              <span class="grow ellipsis">{t(`pr.m.${m}`)}</span>
              {#if h && h.bestScore > 0}
                {#if b}<span class="badge {b.cls}"><Award />{t(`sx.badge.${b.key}`)}</span>{/if}
                <b class="tabular">{h.bestScore}</b>
              {:else}
                <span class="hint">{t("sx.noRecord")}</span>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    </div>

    <section class="card card-pad anim-up" id="report">
      <div class="card-head"><span class="card-title">{t("sx.report")}</span></div>
      <div class="report">
        <div class="rs">
          <div class="with-icon">
            <Search />
            <input class="input" bind:value={q} placeholder={t("sx.reportPh")} spellcheck="false" />
          </div>
          {#if results.length}
            <div class="rl anim-pop">
              {#each results as w (w.id)}
                <button onclick={() => report(w.id)}>
                  <span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span><span class="ellipsis grow">{w.word}</span><span class="muted ellipsis">{w.translation}</span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
        {#if pw}
          <div class="rcard anim-pop">
            <div class="rh">
              <div class="grow">
                <h3>{fullWord(pw)}</h3>
                <p class="muted">{pw.translation}</p>
              </div>
              <button class="btn btn-sm btn-ghost" onclick={() => { app.wordsFocus = pw.id; go("words"); }}>{t("sx.open")}<ArrowRight /></button>
              <button class="icon-btn" aria-label="×" onclick={() => (picked = null)}><X /></button>
            </div>
            <div class="rk">
              <div class="ringc">
                <Ring value={learnPercent(pw)} size={52} stroke={6} color="var(--sage)"><b class="sm">{learnPercent(pw)}%</b></Ring>
                <span>{t("sx.r.progress")}</span>
              </div>
              <div><span>{t("sx.r.seen")}</span><b>{pw.reviews}</b></div>
              <div><span>{t("sx.r.mistakes")}</span><b class:bad={pw.mistakes > 0}>{pw.mistakes}</b></div>
              <div>
                <span>{t("sx.r.difficulty")}</span>
                <b class="d-{diffKey}">{t(`sx.diff.${diffKey}`)}{pw.reviews ? ` · ${diffIdx}` : ""}</b>
              </div>
              <div><span>{t("w.d.next")}</span><b>{relDay(pw.nextReview)}</b></div>
              <div><span>{t("w.d.added")}</span><b>{fmtDate(pw.createdAt)}</b></div>
            </div>
          </div>
        {:else}
          <p class="hint rempty">{t("sx.reportEmpty")}</p>
        {/if}
      </div>
    </section>
  </div>
</div>

<style>
  .page-inner { display: flex; flex-direction: column; gap: 14px; }
  .page-head { margin-bottom: 4px; }

  .strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 0; overflow: hidden; }
  .cell { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 14px 18px; border: none; border-left: 1px solid var(--border); background: transparent; text-align: left; color: var(--text-primary); }
  .cell:first-child { border-left: none; }
  button.cell:hover { background: var(--bg-hover); }
  .cell .k { font-size: 12px; color: var(--text-secondary); }
  .cell b { display: inline-flex; align-items: center; gap: 6px; font-size: 22px; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; }
  .cell b small { font-size: 14px; font-weight: 500; color: var(--text-muted); }
  .cell b :global(svg) { width: 18px; height: 18px; color: var(--text-muted); }
  .cell b :global(svg.lit) { color: var(--amber); }
  .cell .s { font-size: 12px; color: var(--text-muted); max-width: 100%; }

  .sums { display: grid; grid-template-columns: 1.4fr 1fr 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .sums div { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .sums span { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sums b { font-size: 17px; font-weight: 600; white-space: nowrap; }
  .sums em { font-style: normal; font-size: 12px; color: var(--text-muted); }
  .sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }

  .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  .two > .card { display: flex; flex-direction: column; min-width: 0; }
  .two .hint { margin-top: 8px; }
  .heatcard { overflow: hidden; }

  .dn { display: flex; align-items: center; gap: 20px; }
  .big { font-size: 19px; font-weight: 700; }
  .lg { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .lrow, .cr, .hw { display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 8px; margin: 0 -8px; border: none; border-radius: var(--r); background: none; font-size: 13.5px; color: var(--text-primary); text-align: left; min-width: 0; }
  .lrow:hover, .cr:hover, .hw:hover { background: var(--bg-hover); }
  .lrow i { width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
  .lrow b { font-weight: 600; }
  .lrow :global(.chev), .cr :global(.chev) { width: 14px; height: 14px; color: var(--text-muted); opacity: 0; }
  .lrow:hover :global(.chev), .cr:hover :global(.chev) { opacity: 1; }

  .list { display: flex; flex-direction: column; gap: 1px; }
  .cn { width: 130px; flex-shrink: 0; }
  .cv { width: 48px; text-align: right; font-size: 12.5px; flex-shrink: 0; }
  .hw b { font-weight: 600; }
  .rc { display: flex; align-items: center; gap: 8px; height: 30px; font-size: 13.5px; }
  .rc b { min-width: 34px; text-align: right; }

  .report { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 20px; align-items: start; }
  .rl { margin-top: 6px; border-radius: var(--r-lg); padding: 4px; background: var(--bg-elevated); box-shadow: var(--shadow-lg); }
  .rl button { width: 100%; display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border: none; background: none; border-radius: var(--r); font-size: 13.5px; color: var(--text-primary); text-align: left; }
  .rl button:hover { background: var(--bg-hover); }
  .rl .muted { max-width: 45%; }
  .rcard { border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px 16px; }
  .rh { display: flex; gap: 6px; align-items: flex-start; margin-bottom: 12px; }
  .rh h3 { font-size: 19px; font-weight: 700; word-break: break-word; }
  .rk { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .rk > div { min-width: 0; padding: 9px 11px; border-radius: var(--r); background: var(--bg-hover); display: flex; flex-direction: column; gap: 2px; }
  .rk span { font-size: 12px; color: var(--text-muted); }
  .rk b { font-size: 15px; font-weight: 600; }
  .rk b.bad { color: var(--danger); }
  .ringc { align-items: center; }
  .sm { font-size: 12px; }
  .d-easy { color: var(--sage); } .d-medium { color: var(--amber); } .d-hard { color: var(--danger); }
  .rempty { padding: 8px 0; }
  .stats-inner { container-type: inline-size; }
  @container (max-width: 860px) {
    .strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cell:nth-child(3) { border-left: none; }
    .cell:nth-child(n + 3) { border-top: 1px solid var(--border); }
    .sums { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .two { grid-template-columns: 1fr; }
    .rk { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .report { grid-template-columns: 1fr; }
  }
</style>
