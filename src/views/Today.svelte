<script lang="ts">
  import { Layers, Play, Flame, Target, CalendarClock, Plus, Upload, PartyPopper, Dumbbell, Timer, ListChecks, Shuffle, Feather, ArrowRight, TriangleAlert, Tags, Sparkles } from "@lucide/svelte";
  import Ring from "../components/Ring.svelte";
  import Bars from "../components/Bars.svelte";
  import { app, go, openEditor } from "../lib/store.svelte";
  import { t, fmtDate, fmtNum, relDay, catName, i18n, localDate } from "../lib/i18n/index.svelte";
  import { addDays, bestStreak, fullWord, localDay } from "../lib/util";

  // read from the app's clock: the page may stay open past midnight
  const today = $derived(new Date(app.now));
  const hour = $derived(today.getHours());
  const greet = $derived(hour < 5 ? "greet.night" : hour < 12 ? "greet.morning" : hour < 18 ? "greet.day" : hour < 22 ? "greet.evening" : "greet.night");

  const total = $derived(app.words.length);
  const learnedPct = $derived(total ? Math.round((app.learnedCount / total) * 100) : 0);
  const learning = $derived(total - app.learnedCount - app.newCount);
  const minutes = $derived(Math.max(1, Math.round((app.due.length * 9) / 60)));
  const goalPct = $derived(Math.min(100, Math.round((app.todayAnswers / app.goal) * 100)));
  const best = $derived(bestStreak(app.stats));

  const nextDue = $derived.by(() => {
    let min: string | null = null;
    for (const w of app.words) if (w.nextReview && (!min || w.nextReview < min)) min = w.nextReview;
    return min;
  });

  const week = $derived.by(() => {
    const m = new Map(app.stats.map((s) => [s.date, s]));
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i - 6);
      const s = m.get(localDay(d));
      const label = localDate(d, { weekday: "short" });
      return { label, values: [s?.reviewCount ?? 0, s?.practiceCount ?? 0], title: `${fmtDate(d, { weekday: "long", day: "numeric", month: "short" })}: ${(s?.reviewCount ?? 0) + (s?.practiceCount ?? 0)}` };
    });
  });

  const hardest = $derived([...app.words].filter((w) => w.mistakes > 0).sort((a, b) => b.mistakes - a.mistakes).slice(0, 6));

  const topCats = $derived.by(() => {
    const m = new Map<string, number>();
    for (const w of app.words) for (const c of w.category) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  });
  const catMax = $derived(Math.max(1, ...topCats.map((c) => c[1])));

  function practice(mode: string) {
    app.practiceFocus = null;
    sessionStorage.setItem("ws-practice-mode", mode);
    go("practice");
  }
</script>

<div class="page">
  <div class="page-inner today-inner">
    <div class="page-head anim-up">
      <div>
        <div class="page-title">{t(greet)}</div>
        <div class="page-sub">{fmtDate(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div>
      </div>
      <div class="row">
        <button class="btn" onclick={() => (app.importOpen = true)}><Upload />{t("today.empty.import")}</button>
        <button class="btn btn-primary" onclick={() => openEditor()}><Plus />{t("nav.add")}</button>
      </div>
    </div>

    {#if !total}
      <div class="card empty anim-up" data-tour="today-empty">
        <div class="empty-icon"><Sparkles /></div>
        <h3>{t("today.empty.title")}</h3>
        <p>{t("today.empty.text")}</p>
        <div class="row" style="margin-top:6px">
          <button class="btn btn-primary btn-lg" onclick={() => openEditor()}><Plus />{t("today.empty.add")}</button>
          <button class="btn btn-lg" onclick={() => (app.importOpen = true)}><Upload />{t("today.empty.import")}</button>
        </div>
      </div>
    {:else}
      <div class="grid">
        <!-- hero -->
        <section class="hero card anim-up" data-tour="today-hero" class:done={!app.due.length}>
          <div class="hero-ic">{#if app.due.length}<Layers />{:else}<PartyPopper />{/if}</div>
          <div class="grow">
            {#if app.due.length}
              <h2>{t("today.due.title", { n: fmtNum(app.due.length) })}</h2>
              <p>{t("today.due.text", { m: minutes })}</p>
            {:else}
              <h2>{t("today.done.title")}</h2>
              <p>{t("today.done.text", { when: relDay(nextDue) })}</p>
            {/if}
          </div>
          {#if app.due.length}
            <button class="btn btn-primary btn-lg" onclick={() => go("review")}><Play />{t("today.due.start")}<span class="kbd light">Ctrl 2</span></button>
          {:else}
            <button class="btn btn-lg" onclick={() => go("practice")}><Dumbbell />{t("today.done.practice")}</button>
          {/if}
        </section>

        <!-- progress ring -->
        <section class="card card-pad anim-up prog" style="animation-delay:40ms">
          <Ring value={learnedPct} size={112} stroke={10} color="var(--sage)">
            <strong class="pct">{learnedPct}%</strong>
            <span class="muted small">{t("today.ring")}</span>
          </Ring>
          <div class="legend">
            <div><i style="background:var(--sage)"></i><span class="grow">{t("stat.learned")}</span><b class="tabular">{fmtNum(app.learnedCount)}</b></div>
            <div><i style="background:var(--accent)"></i><span class="grow">{t("stat.learning")}</span><b class="tabular">{fmtNum(learning)}</b></div>
            <div><i style="background:var(--text-muted)"></i><span class="grow">{t("stat.new")}</span><b class="tabular">{fmtNum(app.newCount)}</b></div>
            <div class="tot"><span class="grow">{t("stat.total")}</span><b class="tabular">{fmtNum(total)}</b></div>
          </div>
        </section>

        <!-- streak + goal -->
        <section class="card card-pad anim-up mini" style="animation-delay:80ms">
          <div class="kpi">
            <div class="kic flame" class:lit={app.streak > 0}><Flame /></div>
            <div>
              <span class="label">{t("today.streak")}</span>
              <strong>{t("today.days", { n: app.streak })}</strong>
              <span class="hint">{t("today.best", { n: Math.max(best, app.streak) })}</span>
            </div>
          </div>
          <div class="divider"></div>
          <div class="kpi">
            <div class="kic target"><Target /></div>
            <div class="grow">
              <span class="label">{t("today.goal")}</span>
              <strong class="tabular">{app.todayAnswers} / {app.goal}</strong>
              <div class="bar" style="margin-top:6px"><i style="width:{goalPct}%;background:{goalPct >= 100 ? 'var(--sage)' : 'var(--amber)'}"></i></div>
            </div>
          </div>
          <div class="divider"></div>
          <div class="kpi">
            <div class="kic cal"><CalendarClock /></div>
            <div>
              <span class="label">{t("today.next")}</span>
              <strong>{app.due.length ? t("time.now") : relDay(nextDue)}</strong>
              {#if app.today.newWords}<span class="hint">{t("today.added")}: {app.today.newWords}</span>{/if}
            </div>
          </div>
        </section>

        <!-- quick start -->
        <section class="card card-pad anim-up" data-tour="today-quick" style="animation-delay:160ms">
          <div class="card-head"><span class="card-title">{t("today.quick")}</span></div>
          <div class="quick">
            <button class="qb" onclick={() => practice("classic")}><Shuffle /><span>{t("pr.m.classic")}</span></button>
            <button class="qb" onclick={() => practice("time_attack")}><Timer /><span>{t("pr.m.time_attack")}</span></button>
            <button class="qb" onclick={() => practice("quiz")}><ListChecks /><span>{t("pr.m.quiz")}</span></button>
            <button class="qb story" onclick={() => go("story")}><Feather /><span>{t("today.storyCta")}</span><ArrowRight class="arr" /></button>
          </div>
        </section>

        <!-- week -->
        <section class="card card-pad anim-up wide" data-tour="today-week" style="animation-delay:120ms">
          <div class="card-head">
            <span class="card-title">{t("today.week")}</span>
            <span class="row small muted"><i class="sw" style="background:var(--accent)"></i>{t("sx.reviews")}<i class="sw" style="background:var(--violet);margin-left:8px"></i>{t("sx.practice")}</span>
          </div>
          <Bars data={week} height={118} highlightLast />
        </section>

        <!-- hardest -->
        <section class="card card-pad anim-up" style="animation-delay:200ms">
          <div class="card-head"><span class="card-title"><TriangleAlert />{t("today.hardest")}</span></div>
          {#if hardest.length}
            <div class="list">
              {#each hardest as w (w.id)}
                <button class="li" onclick={() => { app.wordsFocus = w.id; go("words"); }}>
                  <span class="art {w.article}">{w.article === "none" ? "—" : w.article}</span>
                  <span class="grow ellipsis"><b>{w.word}</b> <span class="muted">· {w.translation}</span></span>
                  <span class="badge bad">{t("today.mistakes", { n: w.mistakes })}</span>
                </button>
              {/each}
            </div>
          {:else}
            <p class="hint">{t("today.noHard")}</p>
          {/if}
        </section>

        <!-- categories -->
        <section class="card card-pad anim-up full" style="animation-delay:240ms">
          <div class="card-head"><span class="card-title"><Tags />{t("today.topCats")}</span></div>
          <div class="cats">
            {#each topCats as [c, n] (c)}
              <div class="cat">
                <div class="row"><span class="grow ellipsis">{catName(c)}</span><span class="tabular muted">{n}</span></div>
                <div class="bar"><i style="width:{(n / catMax) * 100}%"></i></div>
              </div>
            {/each}
          </div>
        </section>
      </div>
    {/if}
  </div>
</div>

<style>
  /* three columns, filled without holes: [progress · goals · quick start] [week ·· hardest] [categories ···] */
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-flow: row dense; gap: 14px; }
  .full { grid-column: 1 / -1; }
  .hero { grid-column: 1 / -1; display: flex; align-items: center; gap: 16px; padding: 18px 20px; position: relative; overflow: hidden; }
    .hero h2 { font-size: 18px; font-weight: 600; }
  .hero p { color: var(--text-secondary); margin-top: 2px; font-size: 14px; }
  .hero-ic { width: 42px; height: 42px; border-radius: var(--r-lg); display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-text); flex-shrink: 0; }
  .done .hero-ic { background: var(--sage-soft); color: var(--sage); }
  .hero-ic :global(svg) { width: 21px; height: 21px; }
  .kbd.light { background: rgba(255, 255, 255, 0.16); border-color: rgba(255, 255, 255, 0.2); color: rgba(255, 255, 255, 0.85); margin-left: 4px; }
  .prog { display: flex; align-items: center; gap: 20px; }
  .pct { font-size: 22px; font-weight: 700; font-family: var(--font-display); letter-spacing: -0.02em; }
  .small { font-size: 11px; }
  .legend { flex: 1; display: flex; flex-direction: column; gap: 7px; font-size: 12.5px; }
  .legend div { display: flex; align-items: center; gap: 8px; }
  .legend i { width: 8px; height: 8px; border-radius: 3px; }
  .legend .tot { border-top: 1px solid var(--border); padding-top: 7px; margin-top: 2px; color: var(--text-secondary); }
  .mini { display: flex; flex-direction: column; justify-content: center; }
  .mini .divider { margin: 10px 0; }
  .kpi { display: flex; gap: 12px; align-items: center; }
  .kpi strong { display: block; font-size: 15px; font-weight: 700; margin-top: 1px; }
  .kpi .label { display: block; font-size: 11px; }
  .kic { width: 34px; height: 34px; border-radius: var(--r); display: grid; place-items: center; flex-shrink: 0; background: var(--bg-hover); color: var(--text-muted); }
  .kic :global(svg) { width: 18px; height: 18px; }
  .flame.lit { background: var(--amber-soft); color: var(--amber); }
  .target { background: var(--amber-soft); color: var(--amber); }
  .cal { background: var(--accent-soft); color: var(--accent-text); }
  .wide { grid-column: span 2; }
  .sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
  .quick { display: flex; flex-direction: column; gap: 6px; }
  .qb { display: flex; align-items: center; gap: 10px; height: 34px; padding: 0 10px; border-radius: var(--r); border: none; background: transparent; cursor: default; font-size: 14px; font-weight: 500; color: var(--text-primary); text-align: left; transition: background 0.12s ease; }
  .qb :global(svg) { width: 16px; height: 16px; color: var(--accent-text); }
  .qb:hover { background: var(--bg-hover); }
  .qb.story { height: auto; min-height: 44px; padding: 8px 10px; }
  .qb.story :global(svg) { color: var(--violet); }
  .qb.story span { flex: 1; }
  .qb :global(.arr) { width: 14px; height: 14px; }
  .list { display: flex; flex-direction: column; gap: 2px; }
  .li { display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 8px; border: none; border-radius: var(--r); background: none; cursor: default; font-size: 14px; text-align: left; color: var(--text-primary); }
  .li:hover { background: var(--bg-hover); }
  .li b { font-weight: 600; }
  .cats { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px 28px; }
  .cat { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
  /* follows the page's own width (the sidebar and the assistant take room too) */
  .today-inner { container-type: inline-size; }
  @container (max-width: 860px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .wide { grid-column: 1 / -1; } }
</style>
