import { expect, test } from "vitest";
import { KINDS, SEVERITIES, STATUSES } from "../validate.js";
import * as m from "./model.js";
import type { StudioFinding, StudioRun } from "./types.js";

test("the model's sort orders are the schema's", () => {
  expect([...m.SEVERITIES]).toEqual([...SEVERITIES]);
  expect([...m.KINDS]).toEqual([...KINDS]);
  expect([...m.STATUSES]).toEqual([...STATUSES]);
});

const finding = (id: string, severity: string, kind: string, status = "open", of?: string, extra: Partial<StudioFinding> = {}): StudioFinding => ({
  id,
  path: `findings/${id}.md`,
  source: "",
  errors: [],
  sections: {},
  title: `Title ${id}`,
  front: { schema: 1, id, kind, severity, status, of, flow: "f", case: "t1-390x844", scenario: "S", route: "/x", viewport: "390x844", browser: "b", build: "0", created: "2026-10-17T18:04:45.550Z", evidence: [] } as never,
  ...extra,
});

const run: StudioRun = {
  id: "r",
  session: {
    schema: 1, id: "r", flow: "f", app: "a", build: "0", status: "done", started: "2026-10-17T18:04:10.342Z", finished: "2026-10-17T18:05:51.890Z", mode: "guided",
    scenarios: [{ name: "S", description: "d", pass: "p" }],
    testers: [], cases: [{ id: "t1-390x844", scenario: "S", viewport: "390x844" }, { id: "t1-1440x900", scenario: "S", viewport: "1440x900" }],
    verdicts: [{ case: "t1-390x844", result: "fail", findings: ["PT-f-001"] }, { case: "t1-1440x900", result: "pass", findings: [] }],
  },
  errors: [], since: null, report: true, evidence: [],
  findings: [
    finding("PT-f-001", "minor", "a11y"),
    finding("PT-f-002", "critical", "bug"),
    finding("PT-f-003", "major", "bug", "duplicate", "PT-f-002"),
    finding("PT-f-004", "major", "a11y", "duplicate", "PT-f-999"), // dangling: stands on its own
    { id: "PT-f-005", path: "findings/PT-f-005.md", source: "broken", errors: ["no YAML frontmatter between --- lines"], sections: {} },
  ],
};

test("duplicates fold under their target, a dangling one stands alone, a broken file is not a row", () => {
  const rows = m.rows(run);
  expect(rows.map((r) => r.finding.id)).toEqual(["PT-f-002", "PT-f-004", "PT-f-001"]); // severity, then kind, then id
  expect(rows[0].duplicates.map((d) => d.id)).toEqual(["PT-f-003"]);
});

// A finding seen in another case: `extra` front fields over the defaults.
const seen = (id: string, severity: string, front: Record<string, unknown>) => {
  const f = finding(id, severity, "bug");
  return { ...f, front: { ...f.front!, ...front } } as StudioFinding;
};

test("problems: one per canonical finding with its duplicates, highest severity, the cases it hit, closed ones last", () => {
  const r: StudioRun = {
    ...run,
    findings: [
      seen("PT-f-001", "minor", { case: "t1-390x844" }),
      seen("PT-f-002", "major", { case: "t1-1440x900" }),
      seen("PT-f-003", "critical", { status: "duplicate", of: "PT-f-002", case: "t1-390x844" }),
      seen("PT-f-004", "critical", { status: "fixed" }),
      seen("PT-f-005", "minor", { status: "duplicate", of: "PT-f-002", case: "t1-1440x900" }),
    ],
  };
  const ps = m.problems(r);
  expect(ps.map((p) => p.lead.id)).toEqual(["PT-f-002", "PT-f-001", "PT-f-004"]);
  expect(ps[0]).toMatchObject({ severity: "critical", closed: false });
  expect(ps[0].members.map((f) => f.id)).toEqual(["PT-f-002", "PT-f-003", "PT-f-005"]);
  expect(ps[0].cases).toEqual(["t1-390x844", "t1-1440x900"]); // session case order, once each
  expect(ps[2]).toMatchObject({ severity: "critical", closed: true });
  expect(m.problemOf(ps, "PT-f-005")).toBe(0);
  expect(m.problemOf(ps, "PT-f-001")).toBe(1);
  expect(m.problemOf(ps, "PT-f-999")).toBe(-1);
});

// A session of `cases` cases with one verdict per result given, in order.
const played = (status: "running" | "done" | "aborted", results: string[], cases = results.length) =>
  ({
    ...run.session!,
    status,
    cases: Array.from({ length: cases }, (_, i) => ({ id: `c${i}`, scenario: "S", viewport: `${i}x1` })),
    verdicts: results.map((result, i) => ({ case: `c${i}`, result, findings: [] })),
  }) as never;

test("pips: one mark per case in case order, thinner past 8, one bar past 16", () => {
  expect(m.pips(played("done", ["fail", "pass", "blocked", "skipped"], 5))).toEqual({ dense: false, marks: ["fail", "pass", "blocked", "none", "none"] });
  expect(m.pips(played("done", Array(9).fill("pass")))).toMatchObject({ dense: true });
  expect(m.pips(played("done", Array(16).fill("pass")))).toMatchObject({ dense: true, marks: Array(16).fill("pass") });
  const bar = m.pips(played("done", [...Array(21).fill("pass"), ...Array(6).fill("fail"), ...Array(3).fill("blocked")], 32));
  expect(bar).toEqual({ bar: { pass: 21, fail: 6, blocked: 3, none: 2 }, title: "21 pass · 6 fail · 3 blocked · 2 no verdict" });
  expect(m.pips(null)).toEqual({ dense: false, marks: [] });
});

test("outcome: the words under a run in the sidebar and its score", () => {
  expect(m.outcome(played("done", ["fail", "pass", "fail", "blocked"]))).toEqual({ tone: "fail", count: 2, of: 4, verb: "failed", text: "2 of 4 failed" });
  expect(m.outcome(played("done", ["pass", "pass"]))).toEqual({ tone: "pass", count: 2, of: 2, verb: "passed", text: "passed" });
  expect(m.outcome(played("done", ["pass", "blocked"]))).toEqual({ tone: "blocked", count: 1, of: 2, verb: "passed", text: "1 of 2 passed" });
  expect(m.outcome(played("running", ["fail"], 6))).toEqual({ tone: "running", count: 1, of: 6, verb: "played", text: "1 of 6 played" });
  expect(m.outcome(played("aborted", ["fail", "pass"], 6))).toEqual({ tone: "aborted", count: 1, of: 2, verb: "failed", text: "aborted" });
  expect(m.outcome(played("aborted", [], 6))).toEqual({ tone: "aborted", count: 0, of: 6, verb: "played", text: "aborted" });
});

test("the last evidence of a case is its highest-numbered screenshot", () => {
  const files = ["t1-390x844-1-login.png", "t1-390x844-10-end.png", "t1-390x844-2-added.png", "t1-1440x900-3-x.png", "notes.txt"];
  expect(m.lastEvidence(files, "t1-390x844")).toBe("t1-390x844-10-end.png");
  expect(m.lastEvidence(files, "t1-1440x900")).toBe("t1-1440x900-3-x.png");
  expect(m.lastEvidence(files, "t2-390x844")).toBeUndefined();
});

test("matrix, duration, dates and viewports", () => {
  const mx = m.matrix(run.session!);
  expect(mx.viewports).toEqual(["390x844", "1440x900"]);
  expect(mx.rows[0].cells[0].verdict?.result).toBe("fail");
  expect(m.duration("2026-10-17T18:04:10.342Z", "2026-10-17T18:05:51.890Z")).toBe("1 min 42 s");
  expect(m.duration("2026-10-17T18:04:10.342Z", "2026-10-17T18:04:37.000Z")).toBe("27 s");
  expect(m.viewport("390x844")).toEqual({ w: 390, h: 844, tall: true, label: "Phone", size: "390×844" });
  expect(m.viewport("1440x900")).toMatchObject({ tall: false, label: "Desktop", size: "1440×900" });
  expect(m.viewport("768x1024").label).toBe("Tablet");
  const local = new Date(2026, 9, 17, 20, 4, 9).toISOString();
  expect(m.day(local)).toBe("17 Oct");
  expect(m.hm(local)).toBe("20:04");
  expect(m.flowName({ flow: "exploratory:retest-todos" } as never)).toBe("retest-todos");
});

// D40's retest convention, as the playtest skill writes it (step 2c).
const retestScenario = {
  name: "Retest PT-todos-001: Password field on sign-in has no label",
  description: "Retest of PT-todos-001 from run 2026-10-17-todos-2. Open /login, then read the form. Last time: Only Email is labelled.",
  pass: "Password input has a visible label",
};

test("a retest scenario names the finding and the run it replays; anything else is not a retest", () => {
  expect(m.parseRetest(retestScenario)).toEqual({ id: "PT-todos-001", run: "2026-10-17-todos-2", title: "Password field on sign-in has no label" });
  expect(m.parseRetest({ ...retestScenario, name: "Sign-in page" })).toBeUndefined(); // name and description must agree
  expect(m.parseRetest({ ...retestScenario, name: "Retest PT-todos-002: Other" })).toBeUndefined();
  expect(m.parseRetest({ ...retestScenario, description: "Retest of PT-todos-001 from a run I forget." })).toBeUndefined();
  expect(m.parseRetest({ name: "Retest the sign-in page", description: "Sign in again" })).toBeUndefined();
});

// A retest run of PT-todos-001 from run `of`, its one case judged `result`.
const retestRun = (id: string, started: string, result?: string, of = "2026-10-17-todos-2"): StudioRun => ({
  id, errors: [], since: null, report: false, evidence: ["t1-1440x900-1-login.png"], findings: [],
  session: {
    ...run.session!, id, flow: "exploratory:retest-todos", mode: "exploratory", started, finished: started,
    scenarios: [{ ...retestScenario, description: retestScenario.description.replace("2026-10-17-todos-2", of) }],
    cases: [{ id: "t1-1440x900", scenario: retestScenario.name, viewport: "1440x900" }],
    verdicts: result ? [{ case: "t1-1440x900", result, findings: result === "fail" ? ["PT-retest-todos-001"] : [] }] : [],
  } as never,
});

test("a finding's retests: every run that replayed it from its own run, oldest first, with the verdict", () => {
  const runs = [
    retestRun("2026-10-18-retest-todos", "2026-10-18T08:00:00.000Z", "pass"),
    retestRun("2026-10-17-retest-todos-2", "2026-10-17T19:00:00.000Z"), // still running: no verdict yet
    retestRun("2026-10-17-retest-todos", "2026-10-17T18:18:13.628Z", "fail"),
    retestRun("2026-10-18-retest-todos-2", "2026-10-18T09:00:00.000Z", "pass", "2026-10-18-todos-2"), // same id, another run
    run,
  ];
  const rs = m.retestsOf(runs, "2026-10-17-todos-2", "PT-todos-001");
  expect(rs.map((r) => [r.run.id, r.result, r.viewport, r.findings])).toEqual([
    ["2026-10-17-retest-todos", "fail", "1440x900", ["PT-retest-todos-001"]],
    ["2026-10-17-retest-todos-2", undefined, "1440x900", []],
    ["2026-10-18-retest-todos", "pass", "1440x900", []],
  ]);
  expect(m.retestsIn(runs[0]).map((r) => r.of)).toEqual([{ id: "PT-todos-001", run: "2026-10-17-todos-2", title: "Password field on sign-in has no label" }]);
  expect(m.retestsIn(run)).toEqual([]);
});

test("what fixed a finding: its latest passing retest, else the run its note names, else nothing known", () => {
  const base = finding("PT-todos-001", "minor", "a11y", "fixed");
  const fixed = (note?: string) => ({ ...base, front: { ...base.front!, note } }) as m.Parsed;
  const runs = [retestRun("2026-10-18-retest-todos", "2026-10-18T08:00:00.000Z", "pass"), retestRun("2026-10-17-retest-todos", "2026-10-17T18:18:13.628Z", "fail")];
  expect(m.fixedBy(runs, "2026-10-17-todos-2", fixed())?.retest?.run.id).toBe("2026-10-18-retest-todos");
  expect(m.fixedBy([], "2026-10-17-todos-2", fixed("passed retest in run 2026-10-19-retest-todos"))).toEqual({ runId: "2026-10-19-retest-todos" });
  expect(m.fixedBy([], "2026-10-17-todos-2", fixed("fixed by hand"))).toEqual({});
  expect(m.fixedBy(runs, "2026-10-17-todos-2", finding("PT-todos-001", "minor", "a11y") as m.Parsed)).toBeUndefined(); // open
});

// The shape of the sample run 2026-10-18-todos-2: 6 cases, 3 problems, 10 findings.
const sample = (status: "done" | "aborted" = "done", extra: StudioFinding[] = []): StudioRun => ({
  ...run,
  session: played(status, ["fail", "fail", "fail", "pass", "fail", "fail"]),
  findings: [
    seen("PT-t-003", "critical", { case: "c1" }),
    seen("PT-t-008", "critical", { status: "duplicate", of: "PT-t-003", case: "c4" }),
    seen("PT-t-009", "major", { status: "duplicate", of: "PT-t-003", case: "c5" }),
    seen("PT-t-005", "major", { case: "c2" }),
    seen("PT-t-010", "major", { status: "duplicate", of: "PT-t-005", case: "c5" }),
    seen("PT-t-001", "minor", { case: "c3" }),
    seen("PT-t-002", "major", { status: "duplicate", of: "PT-t-001", case: "c0" }),
    seen("PT-t-004", "major", { status: "duplicate", of: "PT-t-001", case: "c1" }),
    ...extra,
  ],
});

test("problems of the same severity: the one seen in more cases first", () => {
  expect(m.problems(sample()).map((p) => [p.lead.id, p.cases.length])).toEqual([["PT-t-003", 3], ["PT-t-001", 3], ["PT-t-005", 2]]);
});

test("Jeyna's lead says what to fix first and why, from the problems", () => {
  expect(m.lead(sample(), [])).toBe("Fix “Title PT-t-003” first. It is critical and was seen in 3 of 6 cases. 2 more problems are open below.");
  const fixedOne = sample("done", [seen("PT-t-011", "critical", { status: "fixed" })]);
  expect(m.lead(fixedOne, [])).toBe("Fix “Title PT-t-003” first. It is critical and was seen in 3 of 6 cases. 2 more problems are open below. 1 is fixed.");
  const question = { ...run, findings: [{ ...finding("PT-f-001", "note", "question") }] };
  expect(m.lead(question, [])).toBe("Look into “Title PT-f-001” first. It is only a note and was seen in 1 of 2 cases.");
});

test("Jeyna's lead when nothing is open, while a run plays, and when it was aborted", () => {
  expect(m.lead({ ...run, session: played("done", ["pass", "pass"]), findings: [] }, [])).toBe("All 2 cases passed and I recorded no problems.");
  expect(m.lead({ ...run, session: played("done", ["pass", "blocked", "skipped"]), findings: [] }, [])).toBe(
    "I recorded no problems, but 2 of 3 cases did not pass. Their verdict notes are with the cases below.",
  );
  const closed = { ...run, findings: [seen("PT-f-001", "major", { status: "fixed" }), seen("PT-f-002", "minor", { status: "wontfix" })] };
  expect(m.lead(closed, [])).toBe("Nothing is left to fix here: 1 fixed and 1 marked won't fix.");
  expect(m.lead({ ...run, session: played("running", ["fail"], 6), findings: [] }, [])).toBe("I am playing this run: 1 of 6 cases have a verdict so far.");
  expect(m.lead(sample("aborted"), [])).toBe(
    "This run was aborted. I played all 6 cases before it stopped, and their verdicts and the 8 findings below still hold.",
  );
  const unsorted = { ...run, session: played("aborted", ["fail", "fail"]), findings: [seen("PT-f-001", "major", { case: "c0" }), seen("PT-f-002", "major", { case: "c1" })] };
  expect(m.lead(unsorted, [])).toBe(
    "This run was aborted. I played all 2 cases before it stopped, and their verdicts and the 2 findings below still hold. No duplicates are marked, so some of these 2 problems may be the same one.",
  );
  const partly = { ...run, session: played("aborted", ["fail", "pass"], 6), findings: [seen("PT-f-001", "major", { case: "c0" })] };
  expect(m.lead(partly, [])).toBe("This run was aborted. I played 2 of 6 cases before it stopped, and their verdicts and the 1 finding below still hold. The other 4 were not played.");
});

test("Jeyna's lead on a retest run says what became of the finding it replayed", () => {
  const target = (status: string): StudioRun => ({ ...run, id: "2026-10-17-todos-2", findings: [{ ...finding("PT-todos-001", "minor", "a11y", status), title: "Password field has no label" }] });
  const pass = retestRun("2026-10-18-retest-todos", "2026-10-18T08:00:00.000Z", "pass");
  expect(m.lead(pass, [target("fixed")])).toBe("“Password field has no label” is fixed: it passed this retest at desktop 1440×900.");
  expect(m.lead(pass, [target("open")])).toBe("“Password field has no label” passed this retest at desktop 1440×900, but PT-todos-001 is still marked open.");
  expect(m.lead(pass, [])).toBe("“Password field on sign-in has no label” passed this retest at desktop 1440×900.");
  const fail = retestRun("2026-10-17-retest-todos", "2026-10-17T18:18:13.628Z", "fail");
  expect(m.lead(fail, [target("open")])).toBe(
    "“Password field has no label” is still there: this retest failed at desktop 1440×900, and I recorded it again as PT-retest-todos-001. Fix it, then retest PT-todos-001 again.",
  );
  const blocked = retestRun("2026-10-17-retest-todos", "2026-10-17T18:18:13.628Z", "blocked");
  expect(m.lead(blocked, [target("open")])).toBe("This retest of “Password field has no label” was blocked at desktop 1440×900, so PT-todos-001 keeps its status.");
});

test("the retest command names the run when a newer run reuses the finding id (the skill takes the newest)", () => {
  const older = { ...run, id: "2026-10-17-todos", findings: [finding("PT-f-001", "minor", "bug")] };
  const newer = { ...run, id: "2026-10-18-todos", findings: [finding("PT-f-001", "major", "bug")] };
  expect(m.retestCommand([newer, older], "2026-10-18-todos", "PT-f-001")).toBe("/jeyna:playtest PT-f-001");
  expect(m.retestCommand([newer, older], "2026-10-17-todos", "PT-f-001")).toBe("/jeyna:playtest PT-f-001 from run 2026-10-17-todos");
});

test("Copy for Claude: the finding's file, what is in it, and how the fix gets proven", () => {
  const f = { ...finding("PT-f-005", "major", "bug"), title: "Priority saved as Normal" } as m.Parsed;
  expect(m.claudePrompt(f, "/p/.jeyna/playtests/r/findings/PT-f-005.md", "/jeyna:playtest PT-f-005")).toBe(
    "Fix the problem Jeyna recorded in /p/.jeyna/playtests/r/findings/PT-f-005.md (PT-f-005: “Priority saved as Normal”). " +
      "The file has the steps to reproduce, what was expected and what happened instead. Leave the finding file as it is. " +
      "When the fix is in, tell me, and I will prove it with /jeyna:playtest PT-f-005: it replays those steps at phone 390×844 and marks the finding fixed when it passes.",
  );
});

test("the fixed line says when and by which retest, or only what the files know", () => {
  const r = retestRun("2026-10-18-retest-todos", new Date(2026, 9, 18, 9, 52).toISOString(), "pass");
  expect(m.fixedText({ retest: m.retestsIn(r)[0] })).toBe("Fixed 18 Oct, 09:52. It passed a retest at desktop 1440×900.");
  expect(m.fixedText({ runId: "2026-10-19-retest-todos" })).toBe("Fixed. Its note says it passed a retest in run 2026-10-19-retest-todos.");
  expect(m.fixedText({}, "done by hand")).toBe("Marked fixed: “done by hand”.");
  expect(m.fixedText({})).toBe("Marked fixed.");
});

test("the hit map in words, and alt text that says what a screenshot shows", () => {
  const s = { ...run.session!, scenarios: [{ name: "Sign-in", description: "d", pass: "p" }, { name: "Add", description: "d", pass: "p" }],
    cases: [{ id: "a", scenario: "Sign-in", viewport: "1440x900" }, { id: "b", scenario: "Sign-in", viewport: "390x844" }, { id: "c", scenario: "Add", viewport: "390x844" }] } as never;
  expect(m.hitLabel(["a", "b", "c"], s)).toBe("Seen in 3 of 3 cases: Sign-in at desktop and phone; Add at phone.");
  expect(m.hitLabel(["c"], s)).toBe("Seen in 1 of 3 cases: Add at phone.");
  expect(m.shotAlt("Sign-in", "390x844", "t1-390x844-2-login-full.png")).toBe("Sign-in at phone 390×844, screenshot 2: login full");
  expect(m.shotAlt("Sign-in", "390x844", "odd.png")).toBe("Sign-in at phone 390×844, screenshot odd.png");
});

test("finding chips in the contact sheet name the problem a duplicate folds into, once", () => {
  const ps = m.problems(sample());
  expect(m.problemsFor(ps, ["PT-t-010", "PT-t-009", "PT-t-003", "PT-t-999"]).map((p) => p.lead.id)).toEqual(["PT-t-005", "PT-t-003"]);
});
