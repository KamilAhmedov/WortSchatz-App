/** Sheets that came from below go away with a swipe downwards, following the finger. */
import { closeTop } from "../lib/layers.svelte";
import { isPhone } from "../lib/platform";

const SHEETS = ".review .queue, .words .detail.open, .web-root .sheet, .backdrop .modal";

export function setupSwipe() {
  let el: HTMLElement | null = null, x = 0, y = 0, at = 0, dy = 0, on = false;

  const letGo = (close: boolean) => {
    const s = el;
    el = null;
    if (!s || !on) return;
    on = false;
    s.style.transition = "transform 0.18s ease-out";
    s.style.transform = close ? "translateY(110%)" : "";
    const clean = () => { s.style.transition = ""; s.style.transform = ""; if (!s.matches(SHEETS)) s.style.animation = ""; };
    if (!close) { setTimeout(clean, 200); return; }
    setTimeout(() => {
      closeTop();
      setTimeout(clean, 260); // still there: it asked first, or may not be closed right now
    }, 130);
  };

  document.addEventListener("touchstart", (e) => {
    el = null;
    if (!isPhone() || e.touches.length !== 1) return;
    const t = e.target as HTMLElement, s = t.closest?.<HTMLElement>(SHEETS);
    if (!s || t.closest("input, textarea")) return;
    // a dialog is moved by its head only; the others from anywhere, once their list is at the top
    if (s.matches(".modal") && !t.closest(".head")) return;
    for (let n: HTMLElement | null = t; n; n = n === s ? null : n.parentElement) if (n.scrollTop > 0) return;
    el = s; x = e.touches[0].clientX; y = e.touches[0].clientY; at = e.timeStamp; dy = 0; on = false;
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if (!el) return;
    if (e.touches.length !== 1) return letGo(false);
    const dx = e.touches[0].clientX - x;
    dy = e.touches[0].clientY - y;
    if (!on) {
      if (dy < -6 || Math.abs(dx) > 10) { el = null; return; }
      if (dy < 8) return;
      on = true;
      el.style.transition = "none";
      el.style.animation = "none";
    }
    if (e.cancelable) e.preventDefault();
    el.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });

  document.addEventListener("touchend", (e) => letGo(on && (dy > 110 || (dy > 40 && dy / Math.max(1, e.timeStamp - at) > 0.5))));
  document.addEventListener("touchcancel", () => letGo(false));
}
