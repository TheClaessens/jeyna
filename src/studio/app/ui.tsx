// The shell and the shared marks: the sidebar (mark, project, sections, runs with their pips), the help sheet, the
// severity diamond, the verdict dot, the crab, and the copy button.
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FindingFront } from "../../validate.js";
import * as m from "../model.js";
import type { StudioIndex, StudioRun } from "../types.js";

export type Section = "playtests" | "live" | "feedback";

// Severity: a diamond in its colour and the word.
export const Sev = ({ severity }: { severity: FindingFront["severity"] }) => <span className={`sev ${severity}`}>{severity}</span>;

// A verdict: a dot in its colour and the word; outline and "no verdict" when the case has none.
export const V = ({ result, children }: { result?: string; children?: ReactNode }) => (
  <span className={`v ${result ?? "none"}`}>{children ?? (result ?? "no verdict")}</span>
);

// Whether a media query matches, kept current (the colour scheme, the half-width layout).
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const q = matchMedia(query);
      q.addEventListener("change", cb);
      return () => q.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
  );
}

// The crab on its navy tile in Night watch, on a light stage tile in Day watch (D42). Empty and idle moments only.
export function Crab({ className }: { className?: string }) {
  const light = useMedia("(prefers-color-scheme: light)");
  return <img src={light ? "/crab-day.svg" : "/crab.svg"} alt="" className={className} />;
}

export const Check = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
export const Cross = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
);

export function Pips({ session }: { session: StudioRun["session"] }) {
  const p = m.pips(session);
  if ("bar" in p) {
    return (
      <span className="pipbar" title={p.title} aria-hidden="true">
        {(Object.keys(p.bar) as m.Mark[]).map((k) => (p.bar[k] ? <i key={k} className={k} style={{ flex: p.bar[k] }} /> : null))}
      </span>
    );
  }
  return (
    <span className={`pips ${p.dense ? "dense" : ""}`} aria-hidden="true">
      {p.marks.map((k, i) => <i key={i} className={`pip ${k}`} />)}
    </span>
  );
}

const ICONS: Record<Section, ReactNode> = {
  playtests: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="7" height="7" rx="1.5" /><rect x="14" y="4" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
  ),
  feedback: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" strokeLinejoin="round" /></svg>
  ),
  live: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" fill="currentColor" /></svg>
  ),
};

// A retest is one scenario named "Retest <id>: <title>" (D31): its row names the finding it played.
const retestOf = (s: NonNullable<StudioRun["session"]>) => (s.scenarios.length === 1 ? /^Retest (PT-[\w-]+):/.exec(s.scenarios[0].name)?.[1] : undefined);

export function Sidebar({ index, connected, section, runId, yours, onHelp }: { index: StudioIndex | null; connected: boolean; section: Section; runId?: string; yours: number; onHelp: () => void }) {
  const runs = index?.runs ?? [];
  const idle = section === "live" && !!index && !index.window.open && !runs.some((r) => r.session?.status === "running");
  const here = (s: Section) => (section === s ? ("page" as const) : undefined);
  return (
    <aside className="side">
      <Link to="/" className="mark" aria-label="Jeyna, home">
        <img src="/anchor.svg" alt="" />
        <b>Jeyna</b>
      </Link>
      <span className={`proj ${connected ? "" : "off"}`} title={connected ? "The studio shows changes under .jeyna/ as they are written." : "The studio sidecar does not answer."}>
        <span className={`diamond ${connected ? "" : "off"}`} aria-hidden="true" />
        <span className="name">{index?.app?.name ?? "this project"}</span>
        <span className="grow" />
        <span className="mono">{connected ? "watching" : "offline"}</span>
      </span>
      <nav className="navs" aria-label="Sections">
        <Link to="/" aria-current={here("playtests")}>{ICONS.playtests}Playtests</Link>
        <Link to="/feedback" aria-current={here("feedback")}>
          {ICONS.feedback}Feedback
          {yours ? <span className="n" title={`${yours} waiting on you: Claude's work to check, or a file to fix`} aria-label={`${yours} waiting on you`}>{yours}</span> : null}
        </Link>
        <Link to="/live" aria-current={here("live")}>{ICONS.live}Live</Link>
      </nav>
      <h2 id="runs-h">Runs</h2>
      <nav className="runs" aria-labelledby="runs-h">
        {runs.map((r) => {
          const s = r.session;
          const retest = s && retestOf(s);
          return (
            <Link key={r.id} to="/runs/$runId" params={{ runId: r.id }} aria-current={r.id === runId ? "page" : undefined} title={r.id} className={s?.status === "aborted" ? "aborted" : undefined}>
              <span className="when">{s ? `${m.day(s.started)} · ${m.hm(s.started)}` : r.id}{retest && <span className="tag">retest</span>}</span>
              <span className="flow">{s ? `${retest ?? m.flowName(s)} · ${m.outcome(s).text}` : r.sessionError ? "session.json does not read" : "no session.json"}</span>
              <Pips session={s} />
            </Link>
          );
        })}
        {index && !runs.length && <span className="meta" style={{ padding: "0 10px" }}>No runs yet.</span>}
      </nav>
      <div className="end">
        {idle && (
          <div className="foot">
            <Crab />
            No run is going and the app window is closed.
          </div>
        )}
        <button type="button" className="helpbtn" onClick={onHelp} aria-keyshortcuts="?">
          Help and keys <kbd aria-hidden="true">?</kbd>
        </button>
      </div>
    </aside>
  );
}

// Copies text and says so for a moment; says so too when the browser refuses (a page without focus, a denied
// permission), with the text to copy by hand. Either is announced.
export function CopyButton({ text, label, className = "", ariaLabel }: { text: string; label: string; className?: string; ariaLabel?: string }) {
  const [said, setSaid] = useState<"" | "Copied" | "failed">("");
  const say = (w: typeof said, ms: number) => {
    setSaid(w);
    setTimeout(() => setSaid(""), ms);
  };
  const copy = () => {
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    done.then(() => say("Copied", 1200), () => say("failed", 6000));
  };
  return (
    <>
      <button type="button" className={`btn ${className}`} onClick={copy} title={text} aria-label={ariaLabel}>
        {said === "Copied" ? "Copied" : said === "failed" ? "Could not copy" : label}
      </button>
      <span className="copyfail" role="status">
        {said === "failed" && <>I could not copy. Select <code>{text}</code> and copy it yourself.</>}
      </span>
    </>
  );
}

// An empty page: the crab, its heading and what to do next.
export const Vacant = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="vacant page">
    <Crab />
    <h1>{title}</h1>
    {children}
  </div>
);

// The help sheet (D42): the keys, five words from the glossary, and where to read more. Opened by ? or the sidebar.
const REPO = "https://github.com/TheClaessens/jeyna";
export function HelpSheet({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const close = () => dialog.current?.close();
  return (
    // Keys stay in the sheet: the pages behind listen on window for j, k and Esc. A click on the backdrop closes it.
    <dialog ref={dialog} className="help" aria-labelledby="help-h" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="in">
        <header>
          <h2 id="help-h">Help</h2>
          <button type="button" className="btn ghost" onClick={close}>Close <kbd>Esc</kbd></button>
        </header>
        <h3>Keys</h3>
        <dl>
          <dt><kbd>j</kbd> <kbd>k</kbd></dt><dd>Next and previous: problems on a run, findings, feedback items and tiles</dd>
          <dt><kbd>Enter</kbd></dt><dd>Open what has the focus</dd>
          <dt><kbd>Esc</kbd></dt><dd>Back to the list; first closes a menu or this sheet</dd>
          <dt><kbd>?</kbd></dt><dd>This sheet</dd>
          <dt><kbd>{mac ? "⌥⇧S" : "Alt Shift S"}</kbd> <kbd>{mac ? "⌥⇧R" : "Alt Shift R"}</kbd></dt><dd>Snap and record, in the app window you open from Live</dd>
        </dl>
        <h3>Words</h3>
        <dl className="words">
          <dt>Case</dt><dd>One scenario at one viewport. Each case gets a verdict: pass, fail, blocked or skipped.</dd>
          <dt>Tester</dt><dd>The subagent that plays one scenario, case by case, each in its own browser.</dd>
          <dt>Finding</dt><dd>One thing a tester saw go wrong: a markdown file in the run's <code>findings/</code>, with its screenshots.</dd>
          <dt>Problem</dt><dd>A finding with its duplicates folded under it, shown as one card on a run.</dd>
          <dt>Feedback item</dt><dd>A snap or recording plus what you wrote should change, for Claude to pick up with <code>/jeyna:feedback</code>.</dd>
        </dl>
        <p className="meta">
          More in the <a className="link" href={`${REPO}#readme`} target="_blank" rel="noreferrer">README</a> and the{" "}
          <a className="link" href={`${REPO}/blob/main/GLOSSARY.md`} target="_blank" rel="noreferrer">glossary</a> on GitHub.
        </p>
      </div>
    </dialog>
  );
}
