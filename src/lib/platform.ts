/**
 * What the web version puts in place of the desktop's own parts. The desktop app never fills
 * this in, so nothing of the web version ends up in it.
 */
import type { Component } from "svelte";

export const platform: {
  web: boolean;
  /** replaces Settings → Data */
  data: Component | null;
  /** Settings → Account (web only) */
  account: Component | null;
  /** replaces "all data on this computer" in the status bar */
  status: Component | null;
  /** texts per language that differ from the desktop's or exist only on the web */
  text: Record<string, Record<string, string>>;
} = { web: false, data: null, account: null, status: null, text: {} };

/** the one-column layout for phones (only the web version sets the class) */
export const isPhone = () => platform.web && document.documentElement.classList.contains("phone");
