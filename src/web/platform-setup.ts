/** Phone or not, the height the keyboard leaves, and the browser's own "install" offer. */
interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
export const install = {
  get ready() { return !!offer; },
  onChange(f: () => void) { listeners.add(f); return () => void listeners.delete(f); },
  async ask() {
    if (!offer) return;
    await offer.prompt();
    offer = null;
    listeners.forEach((f) => f());
  },
};
export const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const isIos = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function setupScreen() {
  const root = document.documentElement;
  root.classList.add("web");
  const phone = matchMedia("(max-width: 760px), (max-height: 500px) and (pointer: coarse)");
  const layout = () => root.classList.toggle("phone", phone.matches);
  layout();
  phone.addEventListener("change", layout);

  // the page is exactly as tall as what is visible: with the keyboard open nothing slides away under it
  const vv = window.visualViewport;
  let full = 0;
  const size = () => {
    layout();
    const zoom = Number((document.body.style as CSSStyleDeclaration & { zoom: string }).zoom) || 1;
    // while the user has zoomed in with two fingers the size must not follow
    if (vv && vv.scale > 1.05) return;
    const h = vv?.height ?? window.innerHeight;
    full = Math.max(full, window.innerHeight);
    root.style.setProperty("--vh", `${h / zoom}px`);
    root.classList.toggle("typing", phone.matches && h < full * 0.78 && !!document.activeElement?.matches("input, textarea"));
    if (window.scrollY || root.scrollTop) window.scrollTo(0, 0);
  };
  size();
  vv?.addEventListener("resize", size);
  vv?.addEventListener("scroll", size);
  window.addEventListener("resize", size);
  window.addEventListener("orientationchange", () => { full = 0; setTimeout(size, 250); });
  document.addEventListener("focusout", () => setTimeout(size, 60));
  new MutationObserver(size).observe(document.body, { attributes: true, attributeFilter: ["style"] });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer = e as InstallEvent;
    listeners.forEach((f) => f());
  });
  // older iPhones ignore "touch-action": no zooming by a double tap or a two-finger gesture on the controls
  document.addEventListener("gesturestart", (e) => e.preventDefault());
}
