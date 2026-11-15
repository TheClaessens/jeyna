import { expect, test } from "vitest";
import type { FeedbackItem } from "../feedback.js";
import { afterTitle, changed, keyFree, nextToCheck, pageTitle, textNote, turn, undoOf, yourTurn } from "./app/derive.js";
import type { StudioIndex } from "./types.js";

const item = (id: string, status?: "open" | "processed" | "done" | "wontfix", text = `Text of ${id}\nmore`): FeedbackItem => ({
  id,
  path: `${id}.md`,
  text,
  source: "",
  errors: status ? [] : ["frontmatter does not parse"],
  front: status && ({ schema: 1, id, status, capture: "snap", frames: [{ file: `${id}.png`, ms: 0 }], source: "live", created: "2026-11-14T20:20:30.543Z" } as never),
});

test("your turn counts what waits on the developer: processed items to check and broken items to fix, never Claude's open ones", () => {
  expect(yourTurn([item("FB-001", "open"), item("FB-002", "processed"), item("FB-003", "done"), item("FB-004", "wontfix"), item("FB-005"), item("FB-006", "processed")])).toBe(3);
  expect(yourTurn([item("FB-001", "open")])).toBe(0);
});

test("the board's turn line uses the column names: the developer's turn first, then a file to fix, then Claude's", () => {
  expect(turn([item("FB-001", "processed"), item("FB-002", "processed"), item("FB-003"), item("FB-004", "open"), item("FB-005", "done")])).toBe(
    "Check Claude's change: 2 items. 1 file does not parse; fix or delete it. Waiting on Claude: 1 item.",
  );
  expect(turn([item("FB-001", "done"), item("FB-002"), item("FB-003")])).toBe("Nothing waits for your check. 2 files do not parse; fix or delete them. Nothing waits on Claude.");
});

test("after Mark done the next item is the next one to check in board order (newest first), wrapping round; none when it was the last", () => {
  const items = [item("FB-001", "processed"), item("FB-002", "open"), item("FB-003", "processed"), item("FB-004"), item("FB-005", "processed"), item("FB-006", "done")];
  // Board order is newest first: FB-005, FB-003, FB-001 wait for a check.
  expect(nextToCheck(items, "FB-005")?.id).toBe("FB-003");
  expect(nextToCheck(items, "FB-003")?.id).toBe("FB-001");
  expect(nextToCheck(items, "FB-001")?.id).toBe("FB-005");
  expect(nextToCheck([item("FB-001", "processed"), item("FB-002", "open")], "FB-001")).toBeUndefined();
});

test("a status change's toast says what happened and which column the item went to (D44)", () => {
  expect(changed({ ids: ["FB-002"], from: "processed", to: "open" })).toBe("FB-002 sent back to Claude and moved to Waiting on Claude.");
  expect(changed({ ids: ["FB-005"], from: "open", to: "wontfix" })).toBe("FB-005 marked won't fix and moved to Closed.");
  expect(changed({ ids: ["FB-002"], from: "processed", to: "wontfix" })).toBe("FB-002 marked won't fix and moved to Closed.");
  expect(changed({ ids: ["FB-003"], from: "done", to: "open" })).toBe("FB-003 reopened and moved to Waiting on Claude.");
  expect(changed({ ids: ["FB-006"], from: "wontfix", to: "open" })).toBe("FB-006 reopened and moved to Waiting on Claude.");
  expect(changed({ ids: ["FB-003"], from: "done", to: "processed" })).toBe("FB-003 moved back to Check Claude's change.");
  // Mark done names its column too (D44), with where the item page went (D43).
  expect(changed({ ids: ["FB-007"], from: "processed", to: "done", next: "FB-002" })).toBe("FB-007 marked done and moved to Closed. Now showing FB-002, the next change to check.");
  expect(changed({ ids: ["FB-002"], from: "processed", to: "done", next: null })).toBe("FB-002 marked done and moved to Closed. Nothing else to check, so you are back on the board.");
  expect(changed({ ids: ["FB-002", "FB-007"], from: "processed", to: "done" })).toBe("2 items marked done and moved to Closed.");
});

test("an undo puts back the status and Claude's note the item had before the change (D44)", () => {
  expect(undoOf({ id: "FB-002", status: "processed", note: "Stacked the button." })).toEqual({ status: "processed", note: "Stacked the button." });
  expect(undoOf({ id: "FB-005", status: "open" })).toEqual({ status: "open" });
});

test("read-only text shows what the title line does not already say (D44)", () => {
  expect(afterTitle("Sign in button must be on screen\nIt is pushed off\n\nStack it.")).toBe("It is pushed off\n\nStack it.");
  expect(afterTitle("Delete needs a confirm step")).toBe("");
  expect(afterTitle("Delete needs a confirm step\n\n")).toBe("");
});

test("the line under the text box says whether the text is saved (D44)", () => {
  expect(textNote({ text: "A", stored: "A", saved: null, path: "FB-001.md" })).toBe("");
  expect(textNote({ text: "A b", stored: "A", saved: null, path: "FB-001.md" })).toBe("The text has changes you have not saved.");
  expect(textNote({ text: "A b ", stored: "A", saved: "A b", path: "FB-001.md" })).toBe("Saved to .jeyna/feedback/FB-001.md.");
  expect(textNote({ text: "A b", stored: "A b", saved: "A b", path: "FB-001.md" })).toBe("Saved to .jeyna/feedback/FB-001.md.");
  expect(textNote({ text: "A b c", stored: "A b", saved: "A b", path: "FB-001.md" })).toBe("The text has changes you have not saved.");
});

const index = {
  app: { name: "sample-app", url: "http://localhost:4173" },
  runs: [
    {
      id: "2026-10-18-todos-2",
      session: { flow: "todos", status: "done", cases: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `c${n}` })), verdicts: [1, 2, 3, 4, 5].map((n) => ({ case: `c${n}`, result: "fail" })).concat({ case: "c6", result: "pass" }) },
      findings: [{ id: "PT-todos-003", title: "Sign in button is off screen" }, { id: "PT-todos-004" }],
    },
    { id: "2026-10-18-broken", session: null, findings: [] },
  ],
  feedback: [item("FB-002", "processed", "Sign in button must be on screen\nIt is pushed off")],
} as unknown as StudioIndex;

test("the tab title names the page, then the project", () => {
  expect(pageTitle("/runs/2026-10-18-todos-2", index)).toBe("5 of 6 failed · todos · sample-app");
  expect(pageTitle("/runs/2026-10-18-broken", index)).toBe("2026-10-18-broken · sample-app");
  expect(pageTitle("/runs/2026-10-18-todos-2/findings/PT-todos-003", index)).toBe("PT-todos-003 Sign in button is off screen · sample-app");
  expect(pageTitle("/runs/2026-10-18-todos-2/findings/PT-todos-004", index)).toBe("PT-todos-004 · sample-app");
  expect(pageTitle("/feedback", index)).toBe("Feedback · sample-app");
  expect(pageTitle("/feedback/FB-002", index)).toBe("FB-002 Sign in button must be on screen · sample-app");
  expect(pageTitle("/live", index)).toBe("Live · sample-app");
  expect(pageTitle("/runs/nope", index)).toBe("No such run · sample-app");
  expect(pageTitle("/elsewhere", index)).toBe("Jeyna studio · sample-app");
  expect(pageTitle("/live", null)).toBe("Jeyna studio");
  expect(pageTitle("/live", { ...index, app: null })).toBe("Live · Jeyna studio");
});

test("a page key acts only outside a field, with no modifier held and no dialog open; a single letter only while single-key shortcuts are on", () => {
  const key = (k: string, mod: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...mod });
  const free = { typing: false, dialog: false, letters: true };
  expect(["c", "a", "r", "t", "d", "j", "k"].every((k) => keyFree(key(k), free))).toBe(true);
  expect(keyFree(key("c"), { ...free, typing: true })).toBe(false);
  expect(keyFree(key("c", { metaKey: true }), free)).toBe(false);
  expect(keyFree(key("c", { ctrlKey: true }), free)).toBe(false);
  expect(keyFree(key("c", { altKey: true }), free)).toBe(false);
  expect(keyFree(key("Escape"), { ...free, dialog: true })).toBe(false);
  // Switched off: the letters do nothing; ?, Esc and Enter still work.
  const off = { ...free, letters: false };
  expect(["c", "a", "r", "t", "d", "j", "k", "D"].some((k) => keyFree(key(k), off))).toBe(false);
  expect(["?", "Escape", "Enter"].every((k) => keyFree(key(k, { shiftKey: k === "?" }), off))).toBe(true);
});
