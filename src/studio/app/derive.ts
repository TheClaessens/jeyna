// What the shell says about the index: the tab title of a page and the Feedback badge (D42); and the words of the
// Feedback pages: whose turn it is, the toast after a status change and what its Undo sends back (D43, D44).
import type { FeedbackItem, FeedbackStatus } from "../../feedback.js";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";

// The developer's turn: processed items wait on their check, broken items on a fix by hand. Open items are Claude's.
export const yourTurn = (items: FeedbackItem[]) => items.filter((i) => !i.front || i.front.status === "processed").length;

// One name per feedback state, saying whose turn it is (D43): the board's columns, the item's stepper and pager, the
// badge, the toasts and the help sheet all use these. `done` and `wontfix` are both Closed.
export const STATE = { open: "Waiting on Claude", processed: "Check Claude's change", closed: "Closed" } as const;

// The board's line of whose turn it is, in the column names: the developer's first.
export function turn(items: FeedbackItem[]): string {
  const broken = items.filter((i) => !i.front).length;
  const check = yourTurn(items) - broken;
  const claude = items.filter((i) => i.front?.status === "open").length;
  return [
    check ? `${STATE.processed}: ${m.plural(check, "item")}.` : "Nothing waits for your check.",
    broken && `${m.plural(broken, "file")} ${broken === 1 ? "does" : "do"} not parse; fix or delete ${broken === 1 ? "it" : "them"}.`,
    claude ? `${STATE.open}: ${m.plural(claude, "item")}.` : "Nothing waits on Claude.",
  ].filter(Boolean).join(" ");
}

// After Mark done on an item page: the next item to check after this one in board order (newest first), wrapping round;
// undefined when nothing else waits for a check, and the developer goes back to the board (D43).
export function nextToCheck(items: FeedbackItem[], id: string): FeedbackItem | undefined {
  const board = [...items].reverse();
  const at = board.findIndex((i) => i.id === id);
  const after = [...board.slice(at + 1), ...board.slice(0, at)];
  return after.find((i) => i.front?.status === "processed");
}

// A status change confirms in the toast with Undo (D44). It says what happened and the column the item went to; Mark
// done also says where an item page went next: the next change to check, or null for the board (D43).
export type Change = { ids: string[]; from: FeedbackStatus; to: FeedbackStatus; next?: string | null };
export function changed({ ids, from, to, next }: Change): string {
  const who = ids.length === 1 ? ids[0] : m.plural(ids.length, "item");
  if (to === "done") {
    const then = next ? ` Now showing ${next}, the next change to check.` : next === null ? " Nothing else to check, so you are back on the board." : "";
    return `${who} marked done and moved to ${STATE.closed}.${then}`;
  }
  if (to === "wontfix") return `${who} marked won't fix and moved to ${STATE.closed}.`;
  if (to === "open") return `${who} ${from === "processed" ? "sent back to Claude" : "reopened"} and moved to ${STATE.open}.`;
  return `${who} moved back to ${STATE.processed}.`;
}

// What an Undo sends for one item: the status it had and Claude's note, which going back to open clears (D44).
export type Before = { id: string; status: FeedbackStatus; note?: string };
export const undoOf = (b: Before): { status: FeedbackStatus; note?: string } => ({ status: b.status, ...(b.note !== undefined && { note: b.note }) });

// The text under the title once it can no longer be edited: the title is its first line, so only the rest (D44).
export const afterTitle = (text: string) => text.split("\n").slice(1).join("\n").trim();

// The line under an open item's text box: saved (the text matches what was last saved), unsaved changes, or nothing.
export function textNote({ text, stored, saved, path }: { text: string; stored: string; saved: string | null; path: string }): string {
  if (saved !== null && text.trim() === saved.trim()) return `Saved to .jeyna/feedback/${path}.`;
  return text.trim() !== stored.trim() ? "The text has changes you have not saved." : "";
}

// The one rule for every page key (D44): never while typing in a field, with a modifier held or a dialog open; a single
// letter only while single-key shortcuts are on. ?, Esc, Enter and the arrows are not single letters.
export const keyFree = (e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }, at: { typing: boolean; dialog: boolean; letters: boolean }) =>
  !e.metaKey && !e.ctrlKey && !e.altKey && !at.typing && !at.dialog && (at.letters || !/^[a-z]$/i.test(e.key));

// The tab title: the page first, then the project, so a row of tabs reads at a glance.
export function pageTitle(path: string, index: StudioIndex | null): string {
  const project = index?.app?.name ?? "Jeyna studio";
  if (!index) return project;
  const [, a, id, b, sub] = path.split("/").map(decodeURIComponent);
  let page = "Jeyna studio";
  if (a === "runs" && id) {
    const run = index.runs.find((r) => r.id === id);
    if (b === "findings" && sub) {
      const f = run?.findings.find((x) => x.id === sub);
      page = f ? (f.title ? `${f.id} ${f.title}` : f.id) : "No such finding";
    } else if (!run) page = "No such run";
    else page = run.session ? `${m.outcome(run.session).text} · ${m.flowName(run.session)}` : run.id;
  } else if (a === "feedback") {
    const item = id ? index.feedback.find((i) => i.id === id) : undefined;
    page = !id ? "Feedback" : item ? `${item.id} ${item.text.split("\n")[0]}`.trim() : "No such feedback";
  } else if (a === "live") page = "Live";
  return page === project ? page : `${page} · ${project}`;
}
