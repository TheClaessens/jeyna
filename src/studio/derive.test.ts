import { expect, test } from "vitest";
import type { FeedbackItem } from "../feedback.js";
import { pageTitle, yourTurn } from "./app/derive.js";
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
