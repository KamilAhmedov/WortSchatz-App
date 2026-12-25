/* The assistant's conversation. It lives for the whole session, so closing the panel keeps it,
   and the cards in it (words from a text, corrections, role play) stay usable as long as the app runs. */
import type { Actions } from "./assistant";
import type { AddWordAction, SentenceLevel } from "./prompts";
import type { Candidate, FixResult, ScenarioId } from "./assistantModes";

export interface Harvest {
  candidates: Candidate[];
  /** keys the user ticked */
  sel: string[];
  /** filled words waiting for the user's click, by key */
  filled: Record<string, AddWordAction>;
  /** keys already added to the list */
  added: string[];
  /** keys the user took back out of the ready list */
  dropped: string[];
  filling: boolean;
  keepSentence: boolean;
  level: SentenceLevel;
  /** "" = all levels */
  levelFilter: string;
  cut: boolean;
  error?: string;
}

export interface Msg {
  id: number;
  role: "user" | "assistant";
  /** what is sent to the model */
  text: string;
  /** what the bubble shows, when it differs from text */
  shown?: string;
  /** a message of a special mode: left out of the ordinary conversation history */
  side?: boolean;
  error?: boolean;
  actions?: Actions;
  /** which offered actions the user already took */
  added?: string[];
  edited?: boolean;
  opened?: boolean;
  harvest?: Harvest;
  fix?: FixResult;
  /** role play: the turn belongs to this run; the translation of the line, shown on demand */
  rp?: number;
  tr?: string;
  showTr?: boolean;
  /** role play: the correction of this (user) message */
  correction?: { corrected: string; why: string };
  /** role play: the setup card, or the summary at its end */
  rpSetup?: { scenario: ScenarioId; level: string; words: string[]; started?: boolean };
  rpSummary?: RpSummary;
}

export interface RpSummary {
  scenario: ScenarioId;
  level: string;
  turns: number;
  fixes: { said: string; corrected: string; why: string }[];
  used: string[];
  unused: string[];
}

export interface RolePlay {
  run: number;
  scenario: ScenarioId;
  level: string;
  /** ids of the user's words woven into the scene */
  words: string[];
}

export const chat = $state<{ msgs: Msg[]; rp: RolePlay | null }>({ msgs: [], rp: null });

let seq = 0;
export const nextId = () => ++seq;

export function push(m: Omit<Msg, "id">): Msg {
  chat.msgs.push({ ...m, id: nextId() });
  return chat.msgs[chat.msgs.length - 1];
}

export const byId = (id: number) => chat.msgs.find((m) => m.id === id);
