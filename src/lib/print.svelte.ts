/* What the hidden print view shows while a PDF is being made. */
import type { Word } from "./types";

export interface PrintJob {
  words: Word[];
  title: string;
  meta: string;
  footer: string;
  columns: { key: string; header: string }[];
  color: string;
}

export const printJob: PrintJob = $state({ words: [], title: "", meta: "", footer: "", columns: [], color: "#2383E2" });
