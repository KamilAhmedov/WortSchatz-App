import { mount } from "svelte";
import "../app.css";
import "./phone.css";
import { platform } from "../lib/platform";
import { unlockAudio } from "../lib/speech";
import { TEXT } from "./texts";
import { setupScreen } from "./platform-setup";
import { setupSwipe } from "./swipe";
import Web from "./Web.svelte";
import WebData from "./WebData.svelte";
import Account from "./Account.svelte";
import SyncStatus from "./SyncStatus.svelte";
import { watchVersion } from "./version";

platform.web = true;
platform.text = TEXT;
platform.data = WebData;
platform.account = Account;
platform.status = SyncStatus;
setupScreen();
setupSwipe();

window.addEventListener("contextmenu", (e) => {
  if (!(e.target as HTMLElement).closest("input, textarea, a, [contenteditable], .selectable")) e.preventDefault();
});
// phones play sound only after a touch
window.addEventListener("pointerup", unlockAudio, { once: true });

// a page left open while a new version came out asks for parts that are gone
window.addEventListener("vite:preloadError", (e) => {
  // once, not in circles; but again for the next new version (an app on the home screen stays open for days)
  if (Date.now() - Number(sessionStorage.getItem("ws-reloaded") ?? 0) < 60_000) return;
  sessionStorage.setItem("ws-reloaded", String(Date.now()));
  e.preventDefault();
  location.reload();
});

mount(Web, { target: document.getElementById("app")! });

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => watchVersion());
}

// for trying things out by hand while developing; not part of a build
if (import.meta.env.DEV) {
  void Promise.all([import("../lib/store.svelte"), import("./session.svelte"), import("../lib/api"), import("../lib/srs")]).then(([M, S, P, R]) => Object.assign(window, { M, S, P, R }));
}
