// The studio's view model: pure functions over the index, shared by the run and finding screens and
// unit-tested in node (no DOM, no node modules), so the browser bundle stays free of server code.
import type { Session } from "../schema.js";
import type { FindingFront } from "../validate.js";
import type { StudioFinding, StudioRun } from "./types.js";

// Sort orders. validate.ts owns the canonical lists (from the zod schema); model.test.ts checks these match.
export const SEVERITIES = ["critical", "major", "minor", "note"] as const;
export const KINDS = ["bug", "ux", "a11y", "question"] as const;
export const STATUSES = ["open", "duplicate", "wontfix", "fixed"] as const;
export const RESULTS = ["pass", "fail", "blocked", "skipped"] as const;

export type Parsed = StudioFinding & { front: FindingFront };
export const parsed = (f: StudioFinding): f is Parsed => !!f.front;

// One finding that stands on its own, with the findings marked duplicate of it folded under it.
export type Row = { finding: Parsed; duplicates: Parsed[] };

export const bySeverity = (a: Parsed, b: Parsed) =>
  SEVERITIES.indexOf(a.front.severity) - SEVERITIES.indexOf(b.front.severity) ||
  KINDS.indexOf(a.front.kind) - KINDS.indexOf(b.front.kind) ||
  a.id.localeCompare(b.id);

// Duplicates fold under the finding their `of` names (D11). One whose target is not in the run stands on its own,
// so it is never dropped from view.
export function rows(run: StudioRun): Row[] {
  const all = run.findings.filter(parsed).sort(bySeverity);
  const ids = new Set(all.map((f) => f.id));
  const folded = (f: Parsed) => f.front.status === "duplicate" && !!f.front.of && ids.has(f.front.of);
  return all
    .filter((f) => !folded(f))
    .map((finding) => ({ finding, duplicates: all.filter((d) => folded(d) && d.front.of === finding.id) }));
}

// A problem: a finding that stands on its own with every duplicate folded under it, one card on the run screen.
// It takes the highest severity of its members and lists the cases they were seen in, in the session's case order.
// Fixed and wontfix problems sort last; within each, severity, then the one seen in more cases (D42), then the lead
// finding's kind and id.
export type Problem = { lead: Parsed; members: Parsed[]; severity: FindingFront["severity"]; cases: string[]; closed: boolean };
export function problems(run: StudioRun): Problem[] {
  const order = run.session?.cases.map((c) => c.id) ?? [];
  const rank = (c: string) => order.indexOf(c) + 1 || order.length + 1;
  return rows(run)
    .map(({ finding, duplicates }) => {
      const members = [finding, ...duplicates];
      return {
        lead: finding,
        members,
        severity: SEVERITIES[Math.min(...members.map((f) => SEVERITIES.indexOf(f.front.severity)))],
        cases: [...new Set(members.map((f) => f.front.case))].sort((a, b) => rank(a) - rank(b)),
        closed: finding.front.status === "fixed" || finding.front.status === "wontfix",
      };
    })
    .sort(
      (a, b) =>
        +a.closed - +b.closed ||
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
        b.cases.length - a.cases.length ||
        bySeverity(a.lead, b.lead),
    );
}
// Which problem a finding belongs to, as its lead or a member; -1 when none (a file that does not parse).
export const problemOf = (ps: Problem[], id: string) => ps.findIndex((p) => p.members.some((f) => f.id === id));

// The pips beside a run in the sidebar: one mark per case in case order (outline when it has no verdict), thinner
// from 9 cases, and from 17 one bar split by verdict with the counts in its title.
export type Mark = "pass" | "fail" | "blocked" | "none";
export type Pips = { dense: boolean; marks: Mark[] } | { bar: Record<Mark, number>; title: string };
const MARK_WORD: Record<Mark, string> = { pass: "pass", fail: "fail", blocked: "blocked", none: "no verdict" };
export function pips(s: Session | null): Pips {
  const marks = (s?.cases ?? []).map((c): Mark => {
    const r = s!.verdicts.find((v) => v.case === c.id)?.result;
    return r === "pass" || r === "fail" || r === "blocked" ? r : "none";
  });
  if (marks.length <= 16) return { dense: marks.length > 8, marks };
  const bar: Record<Mark, number> = { pass: 0, fail: 0, blocked: 0, none: 0 };
  for (const k of marks) bar[k]++;
  const title = (Object.keys(bar) as Mark[]).filter((k) => bar[k]).map((k) => `${bar[k]} ${MARK_WORD[k]}`).join(" · ");
  return { bar, title };
}

// A run's outcome: the words under it in the sidebar and the score at the top of its page (`count` of `of` cases
// `verb`). Any fail leads; else the passes. A running run counts what it played; an aborted one scores what it judged.
export type Outcome = { tone: "pass" | "fail" | "blocked" | "running" | "aborted"; count: number; of: number; verb: "failed" | "passed" | "played"; text: string };
export function outcome(s: Session): Outcome {
  const judged = s.verdicts.length;
  const fail = s.verdicts.filter((v) => v.result === "fail").length;
  const pass = s.verdicts.filter((v) => v.result === "pass").length;
  if (s.status === "running") return { tone: "running", count: judged, of: s.cases.length, verb: "played", text: `${judged} of ${s.cases.length} played` };
  const of = s.status === "aborted" ? judged : s.cases.length;
  const score = !of ? { count: 0, of: s.cases.length, verb: "played" as const } : fail ? { count: fail, of, verb: "failed" as const } : { count: pass, of, verb: "passed" as const };
  if (s.status === "aborted") return { tone: "aborted", ...score, text: "aborted" };
  if (fail) return { tone: "fail", ...score, text: `${fail} of ${of} failed` };
  return pass === of && of ? { tone: "pass", ...score, text: "passed" } : { tone: "blocked", ...score, text: `${pass} of ${of} passed` };
}

// Evidence files are <caseId>-<n>-<label>.png; a case's last screenshot is the one with the highest n.
export function lastEvidence(files: string[], caseId: string): string | undefined {
  let best: string | undefined;
  let n = -1;
  for (const f of files) {
    const k = f.startsWith(`${caseId}-`) ? /^(\d+)-.*\.(png|jpe?g|webp)$/i.exec(f.slice(caseId.length + 1)) : null;
    if (k && Number(k[1]) > n) [best, n] = [f, Number(k[1])];
  }
  return best;
}

// Scenario × viewport matrix: one row per scenario of the run, one column per viewport the cases cover, in order.
export type Cell = { caseId?: string; verdict?: Session["verdicts"][number] };
export function matrix(session: Session): { viewports: string[]; rows: { scenario: Session["scenarios"][number]; cells: Cell[] }[] } {
  const viewports = [...new Set(session.cases.map((c) => c.viewport))];
  return {
    viewports,
    rows: session.scenarios.map((scenario) => ({
      scenario,
      cells: viewports.map((vp) => {
        const c = session.cases.find((c) => c.scenario === scenario.name && c.viewport === vp);
        return { caseId: c?.id, verdict: c && session.verdicts.find((v) => v.case === c.id) };
      }),
    })),
  };
}

// A viewport string ("390x844") as the studio names it: Phone, Tablet or Desktop by width, and taller than wide or not.
export function viewport(vp: string) {
  const [w, h] = vp.split("x").map(Number);
  return { w, h, tall: h > w, label: w < 600 ? "Phone" : w < 1024 ? "Tablet" : "Desktop", size: `${w}×${h}` };
}

// --- Small formatters, local time (the ISO value stays in a title attribute where it matters).
const pad = (n: number) => String(n).padStart(2, "0");
export function clock(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function dateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock(iso)}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const day = (iso: string) => `${new Date(iso).getDate()} ${MONTHS[new Date(iso).getMonth()]}`;
export const hm = (iso: string) => clock(iso).slice(0, 5);
export function duration(fromIso: string, toIso: string | number): string {
  const s = Math.max(0, Math.round(((typeof toIso === "number" ? toIso : Date.parse(toIso)) - Date.parse(fromIso)) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return [h && `${h} h`, (h || m) && `${m} min`, !h && `${r} s`].filter(Boolean).join(" ");
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Flow name for the eyebrow and the sidebar: "exploratory:retest-todos" reads as retest-todos.
export const flowName = (s: Session) => s.flow.replace(/^exploratory:/, "");

// --- Retests (D40, D42). The playtest skill names a retest's one scenario `Retest <id>: <title>` and describes it
// `Retest of <id> from run <run>. …`. Both must agree, or the scenario is not read as a retest: no match, no link.
// Local copy of schema.ts's FINDING_ID, so the browser bundle does not pull in zod.
const ID = "PT-[a-z0-9]+(?:-[a-z0-9]+)*-\\d{3,}";
export type RetestOf = { id: string; run: string; title: string };
export function parseRetest(sc: { name: string; description: string }): RetestOf | undefined {
  const n = new RegExp(`^Retest (${ID}): (.+)$`).exec(sc.name);
  const d = new RegExp(`^Retest of (${ID}) from run ([A-Za-z0-9][A-Za-z0-9._-]*)\\.(?:\\s|$)`).exec(sc.description);
  return n && d && n[1] === d[1] ? { id: n[1], run: d[2], title: n[2] } : undefined;
}

// One played case of a retest: which finding of which run it replayed, its verdict (none while it runs) and the
// findings it recorded. `when` is when the retest run ended, else when it started.
export type Retest = { of: RetestOf; run: StudioRun; caseId: string; viewport: string; result?: string; findings: string[]; when: string };
export function retestsIn(run: StudioRun): Retest[] {
  const s = run.session;
  if (!s) return [];
  return s.scenarios.flatMap((sc) => {
    const of = parseRetest(sc);
    if (!of) return [];
    return s.cases
      .filter((c) => c.scenario === sc.name)
      .map((c) => {
        const v = s.verdicts.find((v) => v.case === c.id);
        return { of, run, caseId: c.id, viewport: c.viewport, result: v?.result, findings: v?.findings ?? [], when: s.finished ?? s.started };
      });
  });
}
export const retestsOf = (runs: StudioRun[], runId: string, findingId: string): Retest[] =>
  runs
    .flatMap(retestsIn)
    .filter((r) => r.of.id === findingId && r.of.run === runId)
    .sort((a, b) => a.run.session!.started.localeCompare(b.run.session!.started));

// What fixed a finding (undefined when it is not fixed): its latest passing retest; else the run its update_status
// note names ("passed retest in run <id>", the skill's wording); else nothing known ({}).
export function fixedBy(runs: StudioRun[], runId: string, f: Parsed): { retest?: Retest; runId?: string } | undefined {
  if (f.front.status !== "fixed") return undefined;
  const retest = retestsOf(runs, runId, f.id).filter((r) => r.result === "pass").at(-1);
  if (retest) return { retest };
  const named = /passed retest in run (\S+?)\.?$/.exec(f.front.note ?? "")?.[1];
  return named ? { runId: named } : {};
}

// "desktop 1440×900", as a sentence names a viewport.
export const vpName = (vp: string) => `${viewport(vp).label.toLowerCase()} ${viewport(vp).size}`;
const q = (s: string) => `“${s}”`;
const SEV_WORD: Record<FindingFront["severity"], string> = { critical: "critical", major: "major", minor: "minor", note: "only a note" };

// Jeyna's lead on a run page (D42): what to do first and why, in her voice. It is shown only inside the speaker
// component, the one place the studio says "I" (D43). Every clause comes from the files: status, verdicts,
// severities, cases, the retested finding's status. `runs` is the index, for a retest's finding.
// `says` is text with links to findings in it; `fix` is the problem to hand over first; `done` when nothing is left
// to do here (a retest that passed, or every problem closed).
export type Seg = string | { text: string; run: string; finding: string };
export type Lead = { says: Seg[]; tone: "plain" | "done"; fix?: Problem };
export const leadText = (says: Seg[]) => says.map((s) => (typeof s === "string" ? s : s.text)).join("");
export function lead(run: StudioRun, runs: StudioRun[]): Lead | undefined {
  const s = run.session;
  if (!s) return undefined;
  const plain = (...says: Seg[]): Lead => ({ says, tone: "plain" });
  const ps = problems(run);
  const findings = run.findings.filter(parsed).length;
  const judged = s.verdicts.length;
  if (s.status === "running") return plain(`I am playing this run: ${judged} of ${s.cases.length} cases have a verdict so far.`);
  if (s.status === "aborted") {
    const unplayed = s.cases.length - judged;
    const played = !judged
      ? `This run was aborted before I played any of its ${plural(s.cases.length, "case")}.`
      : `This run was aborted. I played ${unplayed ? `${judged} of ${s.cases.length}` : `all ${judged}`} cases before it stopped, and their verdicts and the ${plural(findings, "finding")} below still hold.`;
    const rest = judged && unplayed ? ` The other ${unplayed} ${unplayed === 1 ? "was" : "were"} not played.` : "";
    const dups = ps.length > 1 && !run.findings.some((f) => f.front?.status === "duplicate") ? ` No duplicates are marked, so some of these ${ps.length} problems may be the same one.` : "";
    return plain(played + rest + dups);
  }
  const retest = retestsIn(run)[0];
  if (retest) {
    const f = runs.find((r) => r.id === retest.of.run)?.findings.find((f) => f.id === retest.of.id);
    const words = q(f?.title ?? retest.of.title);
    const title: Seg = f ? { text: words, run: retest.of.run, finding: f.id } : words;
    const at = vpName(retest.viewport);
    if (retest.result === "pass") {
      const done = (...says: Seg[]): Lead => ({ says, tone: s.status === "done" ? "done" : "plain" });
      if (!f?.front || f.front.status === "fixed") return done(title, ` ${f?.front ? "is fixed: it passed" : "passed"} this retest at ${at}.`);
      return done(title, ` passed this retest at ${at}, but ${retest.of.id} is still marked ${f.front.status}.`);
    }
    if (retest.result === "fail") {
      const again: Seg[] = retest.findings.length
        ? [", and I recorded it again as ", ...retest.findings.flatMap((id, i): Seg[] => [...(i ? [", "] : []), { text: id, run: run.id, finding: id }])]
        : [];
      return plain(title, ` is still there: this retest failed at ${at}`, ...again, `. Fix it, then retest ${retest.of.id} again.`);
    }
    if (retest.result) return plain("This retest of ", title, ` was ${retest.result} at ${at}, so ${retest.of.id} keeps its status.`);
  }
  const open = ps.filter((p) => !p.closed);
  const fixed = ps.filter((p) => p.lead.front.status === "fixed").length;
  const wontfix = ps.length - open.length - fixed;
  if (open.length) {
    const [top, ...rest] = open;
    const verb = top.lead.front.kind === "question" ? "Look into" : "Fix";
    const why = [
      `It is ${SEV_WORD[top.severity]} and was seen in ${top.cases.length} of ${plural(s.cases.length, "case")}.`,
      rest.length && `${rest.length} more ${rest.length === 1 ? "problem is" : "problems are"} open below.`,
      fixed && `${fixed} ${fixed === 1 ? "is" : "are"} fixed.`,
    ].filter(Boolean).join(" ");
    return { says: [`${verb} `, { text: q(top.lead.title ?? top.lead.id), run: run.id, finding: top.lead.id }, ` first. ${why}`], tone: "plain", fix: top };
  }
  if (ps.length) return { says: [`Nothing is left to fix here: ${[fixed && `${fixed} fixed`, wontfix && `${wontfix} marked won't fix`].filter(Boolean).join(" and ")}.`], tone: "done" };
  const notPassed = s.verdicts.filter((v) => v.result !== "pass").length + s.cases.length - judged;
  if (!notPassed) return plain(`All ${plural(s.cases.length, "case")} passed and I recorded no problems.`);
  return plain(`I recorded no problems, but ${notPassed} of ${plural(s.cases.length, "case")} did not pass. Their verdict notes are with the cases below.`);
}

// A run as the finding bar and the retest pointer name it: "todos · 18 Oct, 09:46".
export const runLabel = (run: StudioRun) => (run.session ? `${flowName(run.session)} · ${day(run.session.started)}, ${hm(run.session.started)}` : run.id);

// On a retest run, what is left in the run the retested finding came from (D43): `/` opens the newest run, which after
// a retest is the retest. Undefined when this is not a retest or that run is not in the index.
export function stillOpen(run: StudioRun, runs: StudioRun[]): { run: string; label: string; open: number; text: string } | undefined {
  const of = retestsIn(run)[0]?.of;
  const source = of && runs.find((r) => r.id === of.run);
  if (!source) return undefined;
  const open = problems(source).filter((p) => !p.closed);
  const self = open.some((p) => p.members.some((f) => f.id === of.id));
  const text = !open.length
    ? "Nothing else is open in the run it came from."
    : self && open.length === 1
      ? "This is the only problem still open in the run it came from."
      : `${plural(open.length, "problem")} ${open.length === 1 ? "is" : "are"} still open in the run it came from${self ? ", this one included" : ""}.`;
  return { run: source.id, label: runLabel(source), open: open.length, text };
}

// A done run that recorded problems and has none left open (D43). Its verdicts stand as played; this is the word the
// score and the run's row add, so a run fixed since does not open on "5 of 6 failed" alone.
export function resolved(run: StudioRun): "all fixed since" | "nothing open since" | undefined {
  if (run.session?.status !== "done") return undefined;
  const ps = problems(run);
  if (!ps.length || ps.some((p) => !p.closed)) return undefined;
  return ps.every((p) => p.lead.front.status === "fixed") ? "all fixed since" : "nothing open since";
}

// A run's row, the same in the sidebar and in the runs strip under 900 px (D43): a retest is named by the finding it
// played and tagged, an aborted run is dimmed. A retest is one scenario named "Retest <id>:" (D31).
export type RunRow = { when: string; flow: string; retest?: string; aborted: boolean };
export function runRow(run: StudioRun): RunRow {
  const s = run.session;
  if (!s) return { when: run.id, flow: run.sessionError ? "session.json does not parse" : "no session.json", aborted: false };
  const retest = s.scenarios.length === 1 ? /^Retest (PT-[\w-]+):/.exec(s.scenarios[0].name)?.[1] : undefined;
  return { when: `${day(s.started)} · ${hm(s.started)}`, flow: `${retest ?? flowName(s)} · ${resolved(run) ?? outcome(s).text}`, ...(retest ? { retest } : {}), aborted: s.status === "aborted" };
}

// How many duplicates are folded into these problems.
export const folded = (ps: Problem[]) => ps.reduce((n, p) => n + p.members.length - 1, 0);

// The severity a finding page shows: its problem's, as the card does, and its own when that differs (D43).
export function severityOf(ps: Problem[], f: Parsed): { problem: FindingFront["severity"]; own?: FindingFront["severity"] } {
  const problem = ps[problemOf(ps, f.id)]?.severity ?? f.front.severity;
  return problem === f.front.severity ? { problem } : { problem, own: f.front.severity };
}

// What "Copy for Claude" hands over from a finding page: the problem's lead finding, so a duplicate points at the
// problem it folds into (D43).
export const handoff = (ps: Problem[], f: Parsed): Parsed => ps[problemOf(ps, f.id)]?.lead ?? f;

// The retest command for a finding. Ids repeat across runs of a flow and the playtest skill retests the newest run's
// finding unless the request names a run, so a finding with a newer namesake gets its run named.
export function retestCommand(runs: StudioRun[], runId: string, id: string): string {
  const newer = runs.some((r) => r.id > runId && r.findings.some((f) => f.id === id));
  return `/jeyna:playtest ${id}${newer ? ` from run ${runId}` : ""}`;
}

// What "Copy for Claude" puts on the clipboard: an instruction Claude can act on, from the developer, with the
// finding's file and how the fix is proven (D42).
export const claudePrompt = (f: Parsed, path: string, retest: string) =>
  `Fix the problem Jeyna recorded in ${path} (${f.id}: ${q(f.title ?? f.id)}). ` +
  "The file has the steps to reproduce, what was expected and what happened instead. Leave the finding file as it is. " +
  `When the fix is in, tell me, and I will prove it with ${retest}: it replays those steps at ${vpName(f.front.viewport)} and marks the finding fixed when it passes.`;

// A finding file's absolute path, as Copy for Claude names it.
export const findingPath = (root: string, runId: string, path: string) => `${root}/.jeyna/playtests/${runId}/${path}`;

// The problems a severity filter shows, as copy-all names them: "critical problems", "problem marked note".
type Severity = FindingFront["severity"];
const sevNoun = (sev: Severity, one: boolean) => (sev === "note" ? `${one ? "problem" : "problems"} marked note` : `${sev} ${one ? "problem" : "problems"}`);

// Copy-all's label (D43, D44): every open problem, or with a severity filter on, the problems it shows.
export const copyAllLabel = (n: number, sev?: Severity) =>
  sev ? `Copy the ${n === 1 ? "" : `${n} `}${sevNoun(sev, n === 1)} for Claude` : n === 1 ? "Copy the open problem for Claude" : `Copy the ${n} open problems for Claude`;

// What a key does on a run page (D44): c hands over the problem the lead says to fix first, as c does on a finding;
// a copies the problems shown; j and k move across the cards. Undefined when the key does nothing there.
export function runKey(key: string, has: { fix: boolean; all: boolean }): "fix" | "all" | "next" | "prev" | undefined {
  if (key === "c") return has.fix ? "fix" : undefined;
  if (key === "a") return has.all ? "all" : undefined;
  return key === "j" ? "next" : key === "k" ? "prev" : undefined;
}

// What "Copy the N open problems for Claude" puts on the clipboard (D43): one instruction, from the developer, naming
// each open problem's finding file, the duplicates beside it, and the retest that proves its fix. With a severity
// filter on (`sev`), the problems it shows, which share one severity (D44).
export function claudeAllPrompt(run: StudioRun, open: Problem[], root: string, runs: StudioRun[], sev?: Severity): string {
  const one = open.length === 1;
  const items = open.map((p, i) => {
    const f = p.lead;
    const dups = p.members.slice(1).map((d) => d.id);
    return [
      `${i + 1}. ${f.id}, ${p.severity}: ${q(f.title ?? f.id)}`,
      `   File: ${findingPath(root, run.id, f.path)}`,
      dups.length && `   Also recorded as ${and(dups)}, in the same folder.`,
      `   Retest: ${retestCommand(runs, run.id, f.id)}, which replays its steps at ${vpName(f.front.viewport)}.`,
    ].filter(Boolean).join("\n");
  });
  return (
    (one
      ? `Fix the open ${sev ? sevNoun(sev, true) : "problem"} Jeyna recorded in run ${run.id}. Its finding file has the steps to reproduce, what was expected and what happened instead. Leave the finding file as it is.`
      : `Fix the ${open.length} open ${sev ? sevNoun(sev, false) : "problems"} Jeyna recorded in run ${run.id}, one at a time${sev ? "" : ", most severe first"}. ` +
        "Each finding file has the steps to reproduce, what was expected and what happened instead. Leave the finding files as they are.") +
    `\n\n${items.join("\n")}\n\n` +
    (one
      ? "When the fix is in, tell me, and I will run its retest. A retest that passes marks that finding fixed."
      : "After each fix, tell me which one is in, and I will run its retest. A retest that passes marks that finding fixed.")
  );
}

// The retests a finding page lists: none when its only retest is the passing one the fixed banner already names (D43).
export function listedRetests(runs: StudioRun[], runId: string, f: Parsed): Retest[] {
  const rs = retestsOf(runs, runId, f.id);
  const by = fixedBy(runs, runId, f)?.retest;
  return rs.length === 1 && by && rs[0].run.id === by.run.id && rs[0].caseId === by.caseId ? [] : rs;
}

// A fixed finding's Then and Now (D43): its first screenshot, and the last one of the passing retest that fixed it.
// Undefined unless both exist; the finding page then shows the flip and drops its own copy of Then (D44).
export type Shot = { run: string; file: string };
export function thenNow(runs: StudioRun[], runId: string, f: Parsed): { then: Shot; now: Shot; retest: Retest } | undefined {
  const retest = fixedBy(runs, runId, f)?.retest;
  const then = f.front.evidence[0];
  const now = retest && lastEvidence(retest.run.evidence, retest.caseId);
  return then && now && retest ? { then: { run: runId, file: then }, now: { run: retest.run.id, file: now }, retest } : undefined;
}

// The fixed state in words: when and at which viewport the retest passed, or only what the files know.
export function fixedText(fix: { retest?: Retest; runId?: string }, note?: string): string {
  if (fix.retest) return `Fixed ${day(fix.retest.when)}, ${hm(fix.retest.when)}. It passed a retest at ${vpName(fix.retest.viewport)}.`;
  if (fix.runId) return `Fixed. Its note says it passed a retest in run ${fix.runId}.`;
  return note ? `Marked fixed: ${q(note)}.` : "Marked fixed.";
}

const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
// The hit map's text equivalent: which cases, per scenario, a problem was seen in.
export function hitLabel(caseIds: string[], s: Session): string {
  const per = new Map<string, string[]>();
  for (const c of s.cases.filter((c) => caseIds.includes(c.id))) per.set(c.scenario, [...(per.get(c.scenario) ?? []), viewport(c.viewport).label.toLowerCase()]);
  return `Seen in ${caseIds.length} of ${plural(s.cases.length, "case")}: ${[...per].map(([sc, vps]) => `${sc} at ${and(vps)}`).join("; ")}.`;
}

// Alt text for an evidence file (<case>-<n>-<label>.png): the scenario, the viewport, and which screenshot it is.
export function shotAlt(scenario: string, vp: string, file: string): string {
  const k = /-(\d+)-(.+)\.(png|jpe?g|webp)$/i.exec(file);
  return `${scenario} at ${vpName(vp)}, screenshot ${k ? `${k[1]}: ${k[2].replace(/-/g, " ")}` : file}`;
}

// The problems a list of finding ids belongs to (a duplicate counts as the problem it folds into), once each, in order.
export const problemsFor = (ps: Problem[], ids: string[]) => [...new Set(ids.map((id) => problemOf(ps, id)).filter((i) => i >= 0))].map((i) => ps[i]);
