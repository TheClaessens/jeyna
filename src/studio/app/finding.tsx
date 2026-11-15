// Studio · Finding: the case file. The hand-off sits at the top beside previous and next (D42): Copy for Claude and
// Copy retest, each with a key, and a lasting next-step line after a copy. A fixed finding says so first, with the
// retest that proved it and then-and-now screenshots; any finding lists its retests. Expected and Actual are the hero,
// then the steps to reproduce, beside or above the screenshot on its stage; the other findings of the same problem.
// j / k step through the problems in the run screen's order, Esc goes back. Give feedback on a screenshot opens it
// full size to select a region and write what should change (D36, D37).
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import * as m from "../model.js";
import type { StudioFinding, StudioIndex, StudioRun } from "../types.js";
import { EvidenceLightbox, SavedToast } from "./capture.js";
import { Attention, evidenceUrl, filePath, rememberFinding } from "./run.js";
import { Speaker } from "./speaker.js";
import { Check, type Copy, CopyButton, CopyNote, Cross, Sev, useMedia, V } from "./ui.js";

const Html = ({ html, className = "" }: { html?: string; className?: string }) => (
  <div className={`prose ${className}`} dangerouslySetInnerHTML={{ __html: html ?? "" }} />
);
const none = (html?: string) => !html || /^<p>None given\.?<\/p>$/.test(html.trim());
const quiet = (e: KeyboardEvent) =>
  e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "") || !!document.querySelector("dialog[open]");

// The fixed state, in Jeyna's words: what fixed it and a link to the retest run. When both have a screenshot, Then and
// Now share one stage the width of the page, switched by a button or t, each opening full size (D43).
function Fixed({ index, run, finding }: { index: StudioIndex; run: StudioRun; finding: m.Parsed }) {
  const fix = m.fixedBy(index.runs, run.id, finding);
  const [show, setShow] = useState<"then" | "now">("now");
  const r = fix?.retest;
  const then = finding.front.evidence[0];
  const now = r && m.lastEvidence(r.run.evidence, r.caseId);
  const both = !!(then && now && r);
  useEffect(() => {
    if (!both) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "t" || quiet(e)) return;
      setShow((s) => (s === "then" ? "now" : "then"));
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [both]);
  if (!fix) return null;
  const named = fix.runId && index.runs.some((x) => x.id === fix.runId) ? fix.runId : undefined;
  const link = r?.run.id ?? named;
  const shots = then && now && r && {
    then: { url: evidenceUrl(run.id, then), alt: `Then: ${m.shotAlt(finding.front.scenario, finding.front.viewport, then)}`, cap: `${m.day(run.session?.started ?? finding.front.created)}, this run` },
    now: { url: evidenceUrl(r.run.id, now), alt: `Now: ${m.shotAlt(finding.front.scenario, r.viewport, now)}`, cap: `${m.day(r.when)}, the retest that passed` },
  };
  const v = m.viewport(finding.front.viewport);
  return (
    <section className="fixedstate" aria-labelledby="fixed-h">
      <Speaker>
        <h2 id="fixed-h"><Check />{m.fixedText(fix, finding.front.note)}</h2>
        {link && (
          <p>
            <Link to="/runs/$runId" params={{ runId: link }} className="link">Open the retest run {link}</Link>
          </p>
        )}
      </Speaker>
      {shots && (
        <div className="thennow">
          <div className="tnbar">
            <span className="seg" role="group" aria-label="Show the screenshot from">
              <button type="button" aria-pressed={show === "then"} onClick={() => setShow("then")}>Then</button>
              <button type="button" aria-pressed={show === "now"} onClick={() => setShow("now")}>Now</button>
            </span>
            <kbd className="khint" title="Press t">t</kbd>
            <span className="cap">{shots[show].cap}</span>
          </div>
          <a className={`tnframe ${v.tall ? "tall" : ""}`} style={{ "--ar": `${v.w} / ${v.h}` } as CSSProperties} href={shots[show].url} target="_blank" rel="noreferrer" title="Open full size in a new tab">
            {(["then", "now"] as const).map((k) => <img key={k} src={shots[k].url} alt={`${shots[k].alt} (opens full size in a new tab)`} hidden={show !== k} />)}
          </a>
        </div>
      )}
    </section>
  );
}

// Every retest of this finding: when, the verdict, the run, and what it recorded. Folded into the fixed banner when
// its only retest is the one that passed (D43).
function Retests({ index, run, finding }: { index: StudioIndex; run: StudioRun; finding: m.Parsed }) {
  const rs = m.listedRetests(index.runs, run.id, finding);
  if (!rs.length) return null;
  return (
    <section className="retests" aria-labelledby="retests-h">
      <h2 id="retests-h">{rs.length === 1 ? "Retested once" : `Retested ${rs.length} times`}</h2>
      <ol>
        {rs.map((r) => (
          <li key={`${r.run.id}-${r.caseId}`}>
            <span title={r.when}>{m.day(r.when)}, {m.hm(r.when)}</span>
            <V result={r.result}>{r.result ?? (r.run.session?.status === "running" ? "running" : "no verdict")}</V>
            <span className="meta">{m.vpName(r.viewport)}</span>
            <Link to="/runs/$runId" params={{ runId: r.run.id }} className="link mono">{r.run.id}</Link>
            {r.findings.map((id) => (
              <Link key={id} to="/runs/$runId/findings/$findingId" params={{ runId: r.run.id, findingId: id }} className="link mono">{id}</Link>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function FindingScreen({ index, run, finding }: { index: StudioIndex; run: StudioRun; finding: StudioFinding }) {
  const { view } = useSearch({ strict: false }) as { view?: "source" };
  const navigate = useNavigate();
  // Below 900 px, beside a terminal: Expected and Actual first, then the capture, then the steps (D43).
  const narrow = useMedia("(max-width: 900px)");
  // Fixed when opened, so the item names this finding even if the page behind changes.
  const [lightbox, setLightbox] = useState<{ run: string; evidence: string; finding: string }>();
  const [saved, setSaved] = useState<string>();
  // The last copy on this finding, for the next-step line; it stays until another finding opens.
  const [copied, setCopied] = useState<Copy & { id: string }>();
  const claudeBtn = useRef<HTMLButtonElement>(null);
  const retestBtn = useRef<HTMLButtonElement>(null);

  const problems = m.problems(run);
  const at = m.problemOf(problems, finding.id);
  const prev = at > 0 ? problems[at - 1].lead : undefined;
  const next = at >= 0 ? problems[at + 1]?.lead : undefined;
  const go = (id: string) => navigate({ to: "/runs/$runId/findings/$findingId", params: { runId: run.id, findingId: id } });
  const back = () => navigate({ to: "/runs/$runId", params: { runId: run.id } });
  const setView = (v?: "source") => navigate({ to: ".", search: v ? { view: v } : {}, replace: true } as never);

  useEffect(() => () => rememberFinding(run.id, finding.id), [run.id, finding.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (quiet(e)) return;
      if (e.key === "j" && next) go(next.id);
      else if (e.key === "k" && prev) go(prev.id);
      else if (e.key === "Escape") back();
      else if (e.key === "c" && claudeBtn.current) claudeBtn.current.click();
      else if (e.key === "r" && retestBtn.current) retestBtn.current.click();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const fr = finding.front;
  const s = run.session;
  const attention: StudioRun = { ...run, errors: run.errors.filter((e) => e.startsWith(`${finding.path}: `)) };
  const others = at >= 0 ? problems[at].members.filter((f) => f.id !== finding.id) : [];
  const vp = fr && m.viewport(fr.viewport);
  const retest = m.retestCommand(index.runs, run.id, finding.id);
  const said = copied?.id === finding.id ? copied : undefined;
  const onCopy = (c: Copy) => setCopied({ ...c, id: finding.id });
  // A duplicate hands over the problem it folds into (D43).
  const target = fr && m.handoff(problems, { ...finding, front: fr });
  const targetRetest = target && m.retestCommand(index.runs, run.id, target.id);

  const nav = (
    <nav className="fnav" aria-label="Finding navigation">
      <Link to="/runs/$runId" params={{ runId: run.id }} className="back">← {m.runLabel(run)}</Link>
      <span className="grow" />
      {target && targetRetest && (
        <span className="acts">
          <span className="act">
            <CopyButton
              btnRef={claudeBtn}
              text={m.claudePrompt(target, filePath(index, run, target.path), targetRetest)}
              what="claude"
              label={target.id === finding.id ? "Copy for Claude" : `Copy ${target.id} for Claude`}
              className={target.front.status !== "fixed" ? "primary" : ""}
              onCopy={onCopy}
            />
            <kbd className="khint" title="Press c">c</kbd>
          </span>
          <span className="act">
            <CopyButton btnRef={retestBtn} text={retest} what="retest" label="Copy retest" onCopy={onCopy} />
            <kbd className="khint" title="Press r">r</kbd>
          </span>
        </span>
      )}
      <span className="pager">
        <span className="meta">{at >= 0 ? `${at + 1} of ${problems.length}` : "not in a problem"}</span>
        <button type="button" className="btn" aria-label="Previous problem (k)" aria-disabled={!prev} onClick={() => prev && go(prev.id)}>↑</button>
        <button type="button" className="btn nextbtn" aria-label={next ? `Next problem: ${next.title ?? next.id} (j)` : "Next problem (j)"} aria-disabled={!next} onClick={() => next && go(next.id)} title={next?.id}>
          {next && <span className="nt">{next.title ?? next.id}</span>} ↓
        </button>
      </span>
    </nav>
  );
  // The next step only after a copy that worked; when the browser refuses, the text to copy by hand (D43).
  const nextStep = (
    <CopyNote copy={said}>
      {said?.what === "claude" &&
        (target && target.id !== finding.id ? (
          <>Next: paste it into your Claude Code session. When Claude says the fix is in, run <span className="mono">{targetRetest}</span>.</>
        ) : (
          <>Next: paste it into your Claude Code session. When Claude says the fix is in, copy the retest and run it.</>
        ))}
      {said?.what === "retest" && <>Next: run <span className="mono">{retest}</span> in Claude Code. If it passes, this finding is marked fixed and says so here.</>}
    </CopyNote>
  );

  // The problem's severity, as its card shows it, and this finding's own beside it when they differ (D43).
  const sev = fr && m.severityOf(problems, { ...finding, front: fr });
  const head = (
    <section className={`fhead ${fr?.status === "fixed" ? "fixed" : ""}`}>
      {fr && vp && sev && (
        <div className="row">
          <span className="sevs">
            <Sev severity={sev.problem} />
            {sev.own && <span className="own">this finding: {sev.own}</span>}
          </span>
          <span className="tag">{fr.kind}</span>
          <span className="mono">{finding.id}</span>
          <span>{fr.scenario} · {vp.label.toLowerCase()} {vp.size} · <span className="mono">{fr.route}</span></span>
          {fr.status !== "open" && fr.status !== "fixed" && (
            <span>
              {fr.status === "wontfix" ? "won't fix" : fr.status}
              {fr.status === "duplicate" && fr.of && <> of <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: fr.of }} className="mono link">{fr.of}</Link></>}
            </span>
          )}
        </div>
      )}
      <h1 className="h1">{finding.title ?? finding.id}</h1>
    </section>
  );

  if (view === "source" || !fr || !vp) {
    return (
      <>
        <div className="fbar">{nav}{nextStep}</div>
        {head}
        <Attention run={attention} />
        <pre className="source">{finding.source}</pre>
        {fr && <p><button type="button" className="textbtn" onClick={() => setView()}>View rendered</button></p>}
      </>
    );
  }
  const parsedFinding = { ...finding, front: fr };
  const past = fr.status === "fixed";

  const ea = (
    <div className={`ea ${vp.tall ? "" : "cols"}`}>
      <div className="box expected"><h2><Check />Expected</h2><Html html={finding.sections.Expected} /></div>
      {/* Once fixed, Actual is what was wrong before the fix: retitled and quiet (D43). */}
      <div className={`box actual ${past ? "past" : ""}`}><h2><Cross />{past ? "Actual, before the fix" : "Actual"}</h2><Html html={finding.sections.Actual} /></div>
    </div>
  );
  const steps = (
    <div className={`steps ${vp.tall ? "" : "across"}`}>
      <h2>Steps to reproduce</h2>
      <Html html={finding.sections.Steps} />
    </div>
  );
  const stage = (
    <figure className={`stage ${vp.tall ? "" : "wide"}`}>
      {fr.evidence.length ? (
        fr.evidence.map((e) => (
          <div key={e} className="shot">
            <a href={evidenceUrl(run.id, e)} target="_blank" rel="noreferrer" className={vp.tall ? "tall" : "wide"} title="Open full size in a new tab">
              <img src={evidenceUrl(run.id, e)} alt={`${m.shotAlt(fr.scenario, fr.viewport, e)} (opens full size in a new tab)`} />
            </a>
            <figcaption className="cap"><span title={e}>{m.shotAlt(fr.scenario, fr.viewport, e)}</span><a href={evidenceUrl(run.id, e)} target="_blank" rel="noreferrer">Open full size ↗</a></figcaption>
            <button type="button" className="btn" style={vp.tall ? { alignSelf: "stretch", justifyContent: "center" } : undefined} onClick={() => setLightbox({ run: run.id, evidence: e, finding: finding.id })}>
              Give feedback on this screenshot
            </button>
          </div>
        ))
      ) : (
        <figcaption className="cap"><span>No screenshot.</span></figcaption>
      )}
    </figure>
  );
  const seen = !!others.length && (
    <div className="seen">
      <h2>{fr.status === "duplicate" ? "Same problem" : "Also seen in"}</h2>
      {others.map((d) => (
        <Link key={d.id} to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: d.id }}>
          <span className="mono">{d.id}</span>
          <span>{d.front.scenario}</span>
          <span className="grow" />
          <span className="meta">{m.viewport(d.front.viewport).label.toLowerCase()}</span>
        </Link>
      ))}
    </div>
  );
  const hand = (
    <div className="hand">
      {!none(finding.sections["Suggested next step"]) && (
        <div className="next"><h2>Suggested next step</h2><Html html={finding.sections["Suggested next step"]} /></div>
      )}
      <details className="more">
        <summary>Details</summary>
        <dl className="kv">
          <dt>File</dt><dd>{filePath(index, run, finding.path)}</dd>
          <dt>Case</dt><dd>{fr.case}</dd>
          <dt>Browser</dt><dd>{fr.browser}</dd>
          <dt>Build</dt><dd>{fr.build}</dd>
          {fr.author && <><dt>Tester</dt><dd>{fr.author}</dd></>}
          <dt>Created</dt><dd title={fr.created}>{m.dateTime(fr.created)}</dd>
          <dt>Status</dt><dd>{fr.status}{fr.of ? ` of ${fr.of}` : ""}{fr.note ? ` · ${fr.note}` : ""}</dd>
          {index.app && <><dt>Route</dt><dd><a href={`${index.app.url.replace(/\/+$/, "")}${fr.route}`}>{fr.route}</a></dd></>}
        </dl>
        <p className="statushow">A retest that passes marks this finding fixed. To mark it won't fix or a duplicate, ask Claude in your session; the studio does not change findings.</p>
        <p style={{ marginTop: 10 }}><button type="button" className="textbtn" onClick={() => setView("source")}>View source</button></p>
      </details>
    </div>
  );

  return (
    <>
      <div className="fbar">{nav}{nextStep}</div>
      <div className="fintro">
        {head}
        <Fixed index={index} run={run} finding={parsedFinding} />
        <Retests index={index} run={run} finding={parsedFinding} />
      </div>
      <Attention run={attention} />
      {narrow ? (
        <>
          <section className="repro">{ea}</section>
          {stage}
          <section className="repro">{steps}{seen}{hand}</section>
        </>
      ) : vp.tall ? (
        <section className="case">
          {stage}
          <div className="repro">{ea}{steps}{seen}{hand}</div>
        </section>
      ) : (
        <>
          <section className="repro">{ea}{steps}</section>
          {stage}
          <section className="lower">{seen || <span />}{hand}</section>
        </>
      )}
      <footer className="meta keysfoot khint">
        <span><kbd>c</kbd> copy for Claude</span>
        <span><kbd>r</kbd> copy retest</span>
        <span><kbd>j</kbd> <kbd>k</kbd> next, previous problem</span>
        <span><kbd>Esc</kbd> back to the run</span>
      </footer>
      {lightbox && <EvidenceLightbox {...lightbox} onClose={() => setLightbox(undefined)} onSaved={setSaved} />}
      {saved && <SavedToast id={saved} onDone={() => setSaved(undefined)} />}
    </>
  );
}
