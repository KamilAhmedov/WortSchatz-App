/**
 * New versions. The app on a phone's home screen can stay open for days, so it looks for one when it
 * comes back into view and offers to refresh. Nothing is reloaded without asking: somebody may be typing.
 */
import { toast } from "../lib/store.svelte";
import { t } from "../lib/i18n/index.svelte";
import { session } from "./session.svelte";

const HOUR = 3_600_000;

export async function watchVersion() {
  const sw = navigator.serviceWorker;
  const reg = await sw.register("/sw.js").catch(() => null);
  if (!reg) return;

  let asked: ServiceWorker | null = null;
  const offer = () => {
    const next = reg.waiting;
    // the very first visit has no older version
    if (!next || !sw.controller || next === asked || session.phase !== "ready") return;
    asked = next;
    toast(t("web.ver.ready"), "info", { ms: 20_000, action: { label: t("web.ver.go"), run: () => take(next) } });
  };
  const take = (next: ServiceWorker) => {
    sw.addEventListener("controllerchange", () => location.reload(), { once: true });
    next.postMessage("ws-take-over");
  };
  reg.addEventListener("updatefound", () => {
    const n = reg.installing;
    n?.addEventListener("statechange", () => n.state === "installed" && offer());
  });

  // the page itself was just fetched fresh from the network: only what waits from before is of interest
  setTimeout(offer, 4000);
  let last = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    offer();
    if (Date.now() - last < HOUR) return;
    last = Date.now();
    reg.update().catch(() => {});
  });
}
