/**
 * Everything that lies on top of a page (dialogs, sheets, menus), in the order it was opened.
 * On a phone the "back" gesture and a swipe downwards close the topmost one. On the desktop this
 * is only bookkeeping: Esc and the mouse work as they always did.
 */
import { untrack } from "svelte";

interface Layer { close: () => void; leaving: boolean }
const stack: Layer[] = [];
export const layers = $state({ n: 0 });
const count = () => (layers.n = stack.filter((l) => !l.leaving).length);

/** Call while a component is being set up: `open` says whether the layer is there, `close` puts it away. */
export function layer(open: () => boolean, close: () => void) {
  $effect(() => {
    if (!open()) return;
    const l: Layer = { close, leaving: false };
    untrack(() => { stack.push(l); count(); });
    return () => { stack.splice(stack.indexOf(l), 1); count(); };
  });
}

/** Closes the topmost layer. Returns false when there was none. */
export function closeTop(): boolean {
  const l = stack.filter((x) => !x.leaving).pop();
  if (!l) return false;
  // it may still be fading out when the next "back" comes; or it stays, because the user is asked first
  l.leaving = true;
  count();
  setTimeout(() => { l.leaving = false; count(); }, 350);
  l.close();
  return true;
}
