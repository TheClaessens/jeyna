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

// Jeyna's lead on a run page (D42): what to do first and why, in her voice ("I" only for what she did). Every clause
// comes from the files: status, verdicts, severities, cases, the retested finding's status. `runs` is the index, for
// a retest's finding.
export function lead(run: StudioRun, runs: StudioRun[]): string | undefined {
  const s = run.session;
  if (!s) return undefined;
  const ps = problems(run);
  const findings = run.findings.filter(parsed).length;
  const judged = s.verdicts.length;
  if (s.status === "running") return `I am playing this run: ${judged} of ${s.cases.length} cases have a verdict so far.`;
  if (s.status === "aborted") {
    const unplayed = s.cases.length - judged;
    const played = !judged
      ? `This run was aborted before I played any of its ${plural(s.cases.length, "case")}.`
      : `This run was aborted. I played ${unplayed ? `${judged} of ${s.cases.length}` : `all ${judged}`} cases before it stopped, and their verdicts and the ${plural(findings, "finding")} below still hold.`;
    const rest = judged && unplayed ? ` The other ${unplayed} ${unplayed === 1 ? "was" : "were"} not played.` : "";
    const dups = ps.length > 1 && !run.findings.some((f) => f.front?.status === "duplicate") ? ` No duplicates are marked, so some of these ${ps.length} problems may be the same one.` : "";
    return played + rest + dups;
  }
  const retest = retestsIn(run)[0];
  if (retest) {
    const f = runs.find((r) => r.id === retest.of.run)?.findings.find((f) => f.id === retest.of.id);
    const title = q(f?.title ?? retest.of.title);
    const at = vpName(retest.viewport);
    if (retest.result === "pass") {
      if (!f?.front || f.front.status === "fixed") return `${title} ${f?.front ? "is fixed: it passed" : "passed"} this retest at ${at}.`;
      return `${title} passed this retest at ${at}, but ${retest.of.id} is still marked ${f.front.status}.`;
    }
    if (retest.result === "fail") {
      const again = retest.findings.length ? `, and I recorded it again as ${retest.findings.join(", ")}` : "";
      return `${title} is still there: this retest failed at ${at}${again}. Fix it, then retest ${retest.of.id} again.`;
    }
    if (retest.result) return `This retest of ${title} was ${retest.result} at ${at}, so ${retest.of.id} keeps its status.`;
  }
  const open = ps.filter((p) => !p.closed);
  const fixed = ps.filter((p) => p.lead.front.status === "fixed").length;
  const wontfix = ps.length - open.length - fixed;
  if (open.length) {
    const [top, ...rest] = open;
    const verb = top.lead.front.kind === "question" ? "Look into" : "Fix";
    return [
      `${verb} ${q(top.lead.title ?? top.lead.id)} first.`,
      `It is ${SEV_WORD[top.severity]} and was seen in ${top.cases.length} of ${plural(s.cases.length, "case")}.`,
      rest.length && `${rest.length} more ${rest.length === 1 ? "problem is" : "problems are"} open below.`,
      fixed && `${fixed} ${fixed === 1 ? "is" : "are"} fixed.`,
    ].filter(Boolean).join(" ");
  }
  if (ps.length) return `Nothing is left to fix here: ${[fixed && `${fixed} fixed`, wontfix && `${wontfix} marked won't fix`].filter(Boolean).join(" and ")}.`;
  const notPassed = s.verdicts.filter((v) => v.result !== "pass").length + s.cases.length - judged;
  if (!notPassed) return `All ${plural(s.cases.length, "case")} passed and I recorded no problems.`;
  return `I recorded no problems, but ${notPassed} of ${plural(s.cases.length, "case")} did not pass. Their verdict notes are with the cases below.`;
}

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
