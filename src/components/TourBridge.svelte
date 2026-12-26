<script lang="ts">
  // Starts the guided tour once the app is ready, offers it to someone new (after the first-run
  // window) and redraws its card when the language changes.
  import { onDestroy } from "svelte";
  import { app } from "../lib/store.svelte";
  import { platform } from "../lib/platform";
  import { i18n } from "../lib/i18n/index.svelte";
  import { closeTour, maybeWelcome, redrawTour, setupTour } from "../lib/tour/index.svelte";

  let started = false;
  let offered = false;
  $effect(() => {
    if (!app.ready || started) return;
    started = true;
    setupTour();
  });
  $effect(() => {
    if (!app.ready || app.welcomeOpen || offered || platform.web) return;
    offered = true;
    const id = setTimeout(() => maybeWelcome(), 900);
    return () => clearTimeout(id);
  });
  $effect(() => {
    void i18n.lang;
    redrawTour();
  });
  onDestroy(closeTour);
</script>
