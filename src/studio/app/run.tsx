// Studio · Run (Playtests), read as Jeyna's report (D42): the score beside the run's facts, her lead (what to fix
// first and why), the run's own summary, what changed since the run before, the open problems (findings with their
// duplicates folded in), the fixed ones, and the cases as a contact sheet of their last screenshots.
import { Link } from "@tanstack/react-router";
import { type CSSProperties, type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";
import * as m from "../model.js";
import type { StudioIndex, StudioRun } from "../types.js";
import { Speaker } from "./speaker.js";
import { useNow } from "./store.js";
import { Check, Pips, Sev, V } from "./ui.js";

export const evidenceUrl = (runId: string, file: string) => `/runs/${encodeURIComponent(runId)}/evidence/${encodeURIComponent(file)}`;
export const filePath = (index: StudioIndex, run: StudioRun, path: string) => m.findingPath(index.root, run.id, path);

// A hand-off copy (D43). The button says "Copied" in place without changing width; the note under it gives the next
// step only after a copy that worked, and when the browser refuses, the text to copy by hand, already selected.
export type Copy = { what: string; ok: boolean; text: string };
export function CopyBtn({ text, what, label, primary, onCopy, btnRef }: { text: string; what: string; label: string; primary?: boolean; onCopy: (c: Copy) => void; btnRef?: Ref<HTMLButtonElement> }) {
  const [flash, setFlash] = useState(false);
  const click = () => {
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    done.then(
      () => {
        setFlash(true);
        setTimeout(() => setFlash(false), 1200);
        onCopy({ what, ok: true, text });
      },
      () => onCopy({ what, ok: false, text }),
    );
  };
  return (
    <button ref={btnRef} type="button" className={`btn copybtn ${primary ? "primary" : ""}`} onClick={click}>
      <span data-on={!flash}>{label}</span>
      <span data-on={flash} aria-hidden="true">Copied</span>
    </button>
  );
}
export function CopyNote({ copy, children }: { copy?: Copy; children: ReactNode }) {
  return (
    <div className="copynote">
      <p className="nextstep" aria-live="polite">{copy && (copy.ok ? children : `The browser did not allow the copy. The text is selected below: press ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘C" : "Ctrl+C"} to copy it.`)}</p>
      {copy && !copy.ok && <ByHand text={copy.text} />}
    </div>
  );
}
function ByHand({ text }: { text: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, [text]);
  return <textarea ref={ref} className="byhand" readOnly rows={5} value={text} aria-label="The text to copy" onFocus={(e) => e.currentTarget.select()} />;
}
// A rendered section as one line of plain text (the problem card's Actual).
export const plain = (html = "") => new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);

// The finding the developer last left, so Esc (or the back link) lands on its card and j continues from there.
let returnTo: { run: string; finding: string } | undefined;
export const rememberFinding = (run: string, finding: string) => void (returnTo = { run, finding });

// Validation lines grouped by file, each a link when it is a finding file. Shown only when there is something.
export function Attention({ run }: { run: StudioRun }) {
  if (!run.errors.length) return null;
  const groups = new Map<string, string[]>();
  for (const line of run.errors) {
    const i = line.indexOf(": ");
    const [path, msg] = i < 0 ? [line, ""] : [line.slice(0, i), line.slice(i + 2)];
    groups.set(path, [...(groups.get(path) ?? []), msg]);
  }
  return (
    <section className="attention" aria-label="Needs attention">
      <h2>Needs attention <span>{m.plural(groups.size, "file")} · the studio shows every file as it is and edits none</span></h2>
      {[...groups].map(([path, msgs]) => {
        const fid = /^findings\/(.+)\.md$/.exec(path)?.[1];
        return (
          <div key={path} className="row">
            <span className="path">{fid ? <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: fid }}>{path}</Link> : path}</span>
            <ul>{msgs.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        );
      })}
    </section>
  );
}

// Below 900 px the sidebar's runs list hides; this strip of runs stands in for it, the current one scrolled into view.
function Strip({ index, run }: { index: StudioIndex; run: StudioRun }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const here = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && here) nav.scrollLeft = here.offsetLeft - nav.clientWidth / 2 + here.clientWidth / 2;
  }, [run.id]);
  return (
    <nav className="strip" aria-label="Runs" ref={ref}>
      {index.runs.map((r) => {
        const row = m.runRow(r);
        return (
          <Link key={r.id} to="/runs/$runId" params={{ runId: r.id }} aria-current={r.id === run.id ? "page" : undefined} title={r.id} className={row.aborted ? "aborted" : undefined}>
            <span className="when">{row.when}{row.retest && <span className="tag">retest</span>}</span>
            <span className="flow">{row.flow}</span>
            <Pips session={r.session} />
          </Link>
        );
      })}
    </nav>
  );
}

// The score beside the run's facts. The number is decoration for the eye; the h1 says it in words.
function Head({ index, run, problems, report, onReport }: { index: StudioIndex; run: StudioRun; problems: m.Problem[]; report: boolean; onReport: () => void }) {
  const s = run.session;
  const now = useNow();
  const [open, setOpen] = useState(false);
  const broken = run.findings.filter((f) => !f.front).length;
  const o = s && m.outcome(s);
  const done = m.resolved(run);
  const seen = problems.reduce((n, p) => n + p.members.length, 0);
  const sub = [
    o?.tone === "aborted" && "Aborted",
    o?.tone === "running" && "Running",
    problems.length ? `${m.plural(problems.length, "problem")}, seen ${m.plural(seen, "time")}` : "no problems recorded",
  ].filter(Boolean).join(" · ");
  return (
    <>
      {/* A run fixed since keeps its verdicts; its tone and the words say nothing is left (D43). */}
      <header className={`score ${done ? "resolved" : o?.tone ?? ""}`}>
        {o && <span className="big" aria-hidden="true">{o.count}<small>/{o.of}</small></span>}
        {o ? (
          <h1 className="what">
            <b className="phrase"><span className="sr">{o.count} of {o.of} </span>{o.of === 1 ? "case" : "cases"} {o.verb}{done && <>, <em className="done">{done}</em></>}</b>
            <span>{sub}</span>
          </h1>
        ) : (
          <h1 className="what">{run.sessionError ? "session.json does not parse" : "no session.json"}<span className="mono">{run.id}</span></h1>
        )}
        <div className="eyebrow">
          {s && (
            <>
              <b>{m.flowName(s)}</b>
              <span title={s.started}>{m.day(s.started)}, {m.hm(s.started)}</span>
              <span>{s.status === "running" ? `running · ${m.duration(s.started, now)}` : m.duration(s.started, s.finished ?? s.started)}</span>
              <span>{m.plural(s.testers.length, "tester")} · {s.mode}</span>
              <span className="mono">{run.id}</span>
            </>
          )}
        </div>
        <div className="rtools">
          {run.report && <button type="button" className="btn ghost" aria-expanded={report} onClick={onReport}>Report</button>}
          <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Details</button>
        </div>
      </header>
      {open && (
        <dl className="kv" style={{ margin: 0 }}>
          {s && <><dt>Build</dt><dd>{s.build}</dd></>}
          {index.app && <><dt>App</dt><dd><a href={index.app.url}>{index.app.url}</a></dd></>}
          {s && <><dt>Started</dt><dd title={s.started}>{m.dateTime(s.started)}{s.finished ? ` → ${m.clock(s.finished)}` : ""}</dd></>}
          {s && <><dt>Testers</dt><dd>{s.testers.map((t) => `${t.id} ${t.model ?? ""}`.trim()).join(" · ") || "none"}</dd></>}
          <dt>Files</dt>
          <dd>
            {m.plural(run.findings.length, "finding file")}, {broken ? `${broken} ${broken === 1 ? "does" : "do"} not parse` : "all parse"} ·{" "}
            {run.errors.length ? `${m.plural(run.errors.length, "line")} need attention` : "nothing needs attention"}
          </dd>
          {run.sessionError && <><dt>session.json</dt><dd>{run.sessionError}</dd></>}
        </dl>
      )}
    </>
  );
}

// Jeyna's lead (D42, D43): her sentence with the findings it names as links, the hand-off for the problem to fix
// first, and on a retest run how much is still open in the run it came from.
function Lead({ index, run }: { index: StudioIndex; run: StudioRun }) {
  const [copy, setCopy] = useState<Copy>();
  const l = m.lead(run, index.runs);
  if (!l) return null;
  const still = m.stillOpen(run, index.runs);
  const fix = l.fix?.lead;
  const retest = fix && m.retestCommand(index.runs, run.id, fix.id);
  return (
    <Speaker className={`say ${l.tone === "done" ? "fixed" : ""}`}>
      <p className="line">
        {l.tone === "done" && <Check />}
        <span>
          {l.says.map((s, i) =>
            typeof s === "string" ? s : (
              <Link key={i} to="/runs/$runId/findings/$findingId" params={{ runId: s.run, findingId: s.finding }} className="link">{s.text}</Link>
            ),
          )}
        </span>
      </p>
      {fix && retest && (
        <div className="leadact">
          <CopyBtn text={m.claudePrompt(fix, filePath(index, run, fix.path), retest)} what="top" label="Copy for Claude" primary onCopy={setCopy} />
          <CopyNote copy={copy}>Next: paste it into your Claude Code session. When Claude says the fix is in, run <span className="mono">{retest}</span>.</CopyNote>
        </div>
      )}
      {still && (
        <p className="still">
          {still.text} <Link to="/runs/$runId" params={{ runId: still.run }} className="link">Open {still.label}</Link>
        </p>
      )}
    </Speaker>
  );
}

// The run's own summary, as the agent wrote it: two lines, and the rest on request.
function Summary({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const p = ref.current;
    if (!p) return;
    const measure = () => setLong(open || p.scrollHeight > p.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(p);
    return () => ro.disconnect();
  }, [text, open]);
  return (
    <div className="summary">
      <p ref={ref} id="run-summary" className={`lead ${open ? "" : "clamp"}`}>{text}</p>
      {long && (
        <button type="button" className="textbtn" aria-expanded={open} aria-controls="run-summary" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Read the whole summary"}
        </button>
      )}
    </div>
  );
}

// report.md as written, inside the studio (D42). The sidecar serves it as plain text.
function Report({ run }: { run: StudioRun }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    fetch(`/runs/${encodeURIComponent(run.id)}/report.md`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`))))
      .then(setText, () => setText("report.md could not be read."));
  }, [run.id]);
  return (
    <section className="report" aria-label="report.md">
      <pre className="source">{text ?? "Reading report.md…"}</pre>
    </section>
  );
}

const RANK: Record<string, number> = { fail: 0, blocked: 1, skipped: 1, pass: 2 };
function Since({ run }: { run: StudioRun }) {
  const d = run.since;
  if (!d?.changed.length) return null;
  const worse = d.changed.filter((c) => (RANK[c.now] ?? 1) < (RANK[c.was] ?? 1)).length;
  const better = d.changed.filter((c) => (RANK[c.now] ?? 1) > (RANK[c.was] ?? 1)).length;
  const lead = [worse && `${worse} got worse`, better && `${better} got better`].filter(Boolean).join(" · ") || `${d.changed.length} changed`;
  return (
    <div className={`since ${worse ? "" : "better"}`}>
      <span className={`v ${worse ? "fail" : "pass"}`}>{lead}</span>
      <span>since <Link to="/runs/$runId" params={{ runId: d.run }}>the run before</Link>:</span>
      <span className="lines">
        {d.changed.map((c, i) => (
          <span key={i} className="line">
            <b>{c.scenario}</b>
            <span className="mono meta">{m.viewport(c.viewport).label.toLowerCase()}</span>
            <V result={c.was} />
            <span className="arrow" aria-label="became">→</span>
            <V result={c.now} />
          </span>
        ))}
      </span>
    </div>
  );
}

// One problem card: thumbnail, what and where, the hit map with its words. A fixed one says when and by what.
function Card({ index, run, p }: { index: StudioIndex; run: StudioRun; p: m.Problem }) {
  const f = p.lead;
  const s = run.session;
  const mx = s && m.matrix(s);
  const shot = f.front.evidence[0];
  const fix = m.fixedBy(index.runs, run.id, f);
  return (
    <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: f.id }} className={`prob ${p.closed ? "closed" : ""} ${fix ? "fixed" : ""}`}>
      <span className="thumb">{shot ? <img src={evidenceUrl(run.id, shot)} alt="" loading="lazy" /> : <span className="meta">no screenshot</span>}</span>
      <span className="body">
        <span className="row">
          <Sev severity={p.severity} />
          <span className="tag">{f.front.kind}</span>
          <span className="meta mono">{f.id} · {f.front.route}</span>
          {p.closed && !fix && <span className="status">{f.front.status === "wontfix" ? "won't fix" : f.front.status}</span>}
        </span>
        <span className="t">{f.title ?? f.id}</span>
        {fix ? (
          <span className="fixline">
            <Check />
            <span>{m.fixedText(fix, f.front.note)}{(fix.retest?.run.id ?? fix.runId) && <span className="mono"> {fix.retest?.run.id ?? fix.runId}</span>}</span>
          </span>
        ) : (
          <span className="actual">{plain(f.sections.Actual)}</span>
        )}
      </span>
      <span className="hit">
        {mx && s && (
          <span className="mini" role="img" aria-label={m.hitLabel(p.cases, s)} title={m.hitLabel(p.cases, s)} style={{ gridTemplateColumns: `repeat(${mx.viewports.length}, 18px)` }}>
            {mx.rows.flatMap((r) => r.cells.map((c, i) => <i key={`${r.scenario.name}-${i}`} className={!c.caseId ? "gap" : p.cases.includes(c.caseId) ? "on" : ""} />))}
          </span>
        )}
        <span aria-hidden="true"><b className="px">{p.cases.length}</b><br /> {p.cases.length === 1 ? "case" : "cases"}</span>
      </span>
    </Link>
  );
}

const LONG = 6; // from this many open problems, a severity filter appears
function Problems({ index, run, problems }: { index: StudioIndex; run: StudioRun; problems: m.Problem[] }) {
  const list = useRef<HTMLDivElement>(null);
  const allBtn = useRef<HTMLButtonElement>(null);
  const [sev, setSev] = useState<string>();
  const [copy, setCopy] = useState<Copy>();
  // j / k move the focus across the cards; Enter opens the focused one (it is a link); c copies the open problems.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === "c" && allBtn.current) {
        allBtn.current.click();
        e.preventDefault();
        return;
      }
      if (e.key !== "j" && e.key !== "k") return;
      const cards = [...(list.current?.querySelectorAll<HTMLAnchorElement>("a.prob") ?? [])];
      if (!cards.length) return;
      const at = cards.indexOf(document.activeElement as HTMLAnchorElement);
      const to = at < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, at + (e.key === "j" ? 1 : -1)));
      cards[to].focus();
      cards[to].scrollIntoView({ block: "nearest" });
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Back from a finding: focus its card, so j continues from there.
  useEffect(() => {
    if (returnTo?.run !== run.id) return;
    const at = m.problemOf(problems, returnTo.finding);
    returnTo = undefined;
    const card = at >= 0 ? list.current?.querySelector<HTMLAnchorElement>(`a.prob[href$="/${CSS.escape(problems[at].lead.id)}"]`) : null;
    if (card) {
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "center" });
    }
  }, []); // on mount only: a later index push must not steal the focus
  if (!problems.length) return null;
  const s = run.session;
  const open = problems.filter((p) => !p.closed);
  const fixed = problems.filter((p) => p.lead.front.status === "fixed");
  const wontfix = problems.filter((p) => p.lead.front.status === "wontfix");
  const sevs = m.SEVERITIES.map((k) => [k, open.filter((p) => p.severity === k).length] as const).filter(([, n]) => n);
  const shown = sev ? open.filter((p) => p.severity === sev) : open;
  const vps = s ? [...new Set(s.cases.map((c) => m.viewport(c.viewport).label.toLowerCase()))] : [];
  const folded = m.folded(open);
  return (
    <div className="groups" ref={list}>
      {!!open.length && (
        <section aria-labelledby="problems-h">
          <div className="h2row">
            <h2 className="h2" id="problems-h">
              <span className="px">{open.length}</span>{open.length === 1 ? "problem" : "problems"} open
              {!!folded && <span className="meta">{m.plural(folded, "duplicate")} folded in</span>}
            </h2>
            {/* Beside the heading when the row has room, else one line of its own under it (D42). */}
            <span className="aside meta">
              {s && (
                <span className="legend">
                  <i aria-hidden="true" /> seen in that case; rows are scenarios, columns {vps.join(", ")}
                </span>
              )}
              <span className="khint"><kbd>j</kbd> <kbd>k</kbd> move, <kbd>Enter</kbd> opens</span>
            </span>
          </div>
          <div className="tools">
            <span className="act">
              <CopyBtn
                btnRef={allBtn}
                text={m.claudeAllPrompt(run, open, index.root, index.runs)}
                what="all"
                label={open.length === 1 ? "Copy the open problem for Claude" : `Copy the ${open.length} open problems for Claude`}
                onCopy={setCopy}
              />
              <kbd className="khint" title="Press c">c</kbd>
            </span>
            {open.length >= LONG && sevs.length > 1 && (
              <span className="seg" role="group" aria-label="Show problems of severity">
                <button type="button" aria-pressed={!sev} onClick={() => setSev(undefined)}>All {open.length}</button>
                {sevs.map(([k, n]) => (
                  <button key={k} type="button" aria-pressed={sev === k} onClick={() => setSev(sev === k ? undefined : k)}>{k} {n}</button>
                ))}
              </span>
            )}
          </div>
          <CopyNote copy={copy}>Next: paste it into your Claude Code session. Each problem in the text names its retest: run it when Claude says that fix is in.</CopyNote>
          <div className="problems">{shown.map((p) => <Card key={p.lead.id} index={index} run={run} p={p} />)}</div>
        </section>
      )}
      {!!fixed.length && (
        <section aria-labelledby="fixed-h">
          <h2 className="h2 fixedh" id="fixed-h"><Check /><span className="px">{fixed.length}</span>fixed</h2>
          <div className="problems">{fixed.map((p) => <Card key={p.lead.id} index={index} run={run} p={p} />)}</div>
        </section>
      )}
      {!!wontfix.length && (
        <section aria-labelledby="wontfix-h">
          <h2 className="h2" id="wontfix-h"><span className="px">{wontfix.length}</span>won't fix</h2>
          <div className="problems">{wontfix.map((p) => <Card key={p.lead.id} index={index} run={run} p={p} />)}</div>
        </section>
      )}
    </div>
  );
}

function Cases({ run, problems }: { run: StudioRun; problems: m.Problem[] }) {
  const s = run.session;
  if (!s?.cases.length) return null;
  const mx = m.matrix(s);
  const vps = mx.viewports.map(m.viewport);
  return (
    <section aria-labelledby="cases-h">
      <h2 className="h2" id="cases-h"><span className="px">{s.cases.length}</span>{s.cases.length === 1 ? "case" : "cases"}<span className="meta">the last screenshot of each, whole</span></h2>
      <div className="sheet" style={{ gridTemplateColumns: `240px ${vps.map((v) => `minmax(0, ${v.tall ? 1 : 1.8}fr)`).join(" ")}` }}>
        <span className="hd">Scenario</span>
        {vps.map((v, i) => <span key={i} className="hd">{v.label} · {v.size}</span>)}
        {mx.rows.map(({ scenario, cells }) => [
          <div key={scenario.name} className="sc">
            <b>{scenario.name}</b>
            <small>Pass when {scenario.pass}</small>
            {[scenario.account ?? s.testers.find((t) => t.scenario === scenario.name && t.account)?.account].map(
              (a) => a && a !== "none" && <small key={a} className="mono">account {a}</small>,
            )}
          </div>,
          ...cells.map((c, i) => {
            const shot = c.caseId && m.lastEvidence(run.evidence, c.caseId);
            const result = c.verdict?.result;
            const alt = shot ? m.shotAlt(scenario.name, mx.viewports[i], shot) : "";
            return (
              <div key={`${scenario.name}-${i}`} className="cell">
                <span className="lbl">{vps[i].label} · {vps[i].size}</span>
                {c.caseId ? (
                  <>
                    <a className={`frame ${result === "fail" ? "fail" : ""} ${vps[i].tall ? "" : "desk"}`} style={{ "--ar": `${vps[i].w} / ${vps[i].h}` } as CSSProperties} href={shot ? evidenceUrl(run.id, shot) : undefined} target="_blank" rel="noreferrer" title={shot ? "Open the screenshot full size in a new tab" : undefined}>
                      {shot ? <img src={evidenceUrl(run.id, shot)} alt={`${alt} (opens full size)`} loading="lazy" /> : <span className="none-shot">no screenshot</span>}
                    </a>
                    <span className="fcap">
                      <V result={result} />
                      {m.problemsFor(problems, c.verdict?.findings ?? []).map((p) => (
                        <Link key={p.lead.id} to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: p.lead.id }} className="chip" title={`${p.lead.id}: ${p.lead.title ?? ""}`}>
                          <Sev severity={p.severity} /><span>{p.lead.title ?? p.lead.id}</span>
                        </Link>
                      ))}
                    </span>
                    {c.verdict?.note && <span className="vnote">{c.verdict.note}</span>}
                  </>
                ) : (
                  <span className="meta">not played at this size</span>
                )}
              </div>
            );
          }),
        ])}
      </div>
    </section>
  );
}

export function RunScreen({ index, run }: { index: StudioIndex; run: StudioRun }) {
  const problems = m.problems(run);
  const [report, setReport] = useState(false);
  return (
    <>
      <Strip index={index} run={run} />
      <section className="top">
        <Head index={index} run={run} problems={problems} report={report} onReport={() => setReport(!report)} />
        {report && <Report run={run} />}
        <Lead index={index} run={run} />
        {run.session?.summary && <Summary text={run.session.summary} />}
        <Since run={run} />
        <Attention run={run} />
      </section>
      <Problems index={index} run={run} problems={problems} />
      <Cases run={run} problems={problems} />
    </>
  );
}
