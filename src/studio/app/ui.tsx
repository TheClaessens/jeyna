// The shell and the shared marks: the sidebar (mark, project, sections, runs with their pips), the help sheet, the
// severity diamond, the verdict dot, the crab, and the copy button.
import { Link } from "@tanstack/react-router";
import { type ReactNode, type Ref, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FindingFront } from "../../validate.js";
import * as m from "../model.js";
import type { StudioIndex, StudioRun } from "../types.js";
import { keyFree, STATE } from "./derive.js";

export type Section = "playtests" | "live" | "feedback";

// Single-key shortcuts (D44): on until the developer switches them off in the help sheet, remembered in this browser.
// Storage can be refused (a private window); the switch still holds for the page's life.
const LETTERS = "jeyna.single-key-shortcuts";
let letters = (() => {
  try {
    return localStorage.getItem(LETTERS) !== "off";
  } catch {
    return true;
  }
})();
const letterSubs = new Set<() => void>();
export function setLetters(on: boolean) {
  letters = on;
  try {
    if (on) localStorage.removeItem(LETTERS);
    else localStorage.setItem(LETTERS, "off");
  } catch {}
  for (const s of letterSubs) s();
}
export const useLetters = () =>
  useSyncExternalStore(
    (cb) => {
      letterSubs.add(cb);
      return () => letterSubs.delete(cb);
    },
    () => letters,
  );
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
// Whether a page's key handler may act on this key now: every page asks this, through keyFree's one rule (D44).
export const pageKey = (e: KeyboardEvent) => keyFree(e, { typing: typing(e.target), dialog: !!document.querySelector("dialog[open]"), letters });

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

// What the project's state word means: said to a screen reader in the sidebar, in a tooltip, and in the help sheet,
// so no one needs the pointer to learn it (D43).
export const WATCHING = "The studio shows changes under .jeyna/ as they are written.";
export const OFFLINE = "The studio sidecar does not answer. Run /jeyna:studio again.";

export function Sidebar({ index, connected, section, runId, yours, onHelp }: { index: StudioIndex | null; connected: boolean; section: Section; runId?: string; yours: number; onHelp: () => void }) {
  const runs = index?.runs ?? [];
  const here = (s: Section) => (section === s ? ("page" as const) : undefined);
  const badge = `${yours} waiting on you, under ${STATE.processed} or as a file to fix`;
  return (
    <aside className="side">
      <Link to="/" className="mark" aria-label="Jeyna, home">
        <img src="/anchor.svg" alt="" />
        <b>Jeyna</b>
      </Link>
      <span className={`proj ${connected ? "" : "off"}`} title={connected ? WATCHING : OFFLINE}>
        <span className={`diamond ${connected ? "" : "off"}`} aria-hidden="true" />
        <span className="name">{index?.app?.name ?? "this project"}</span>
        <span className="grow" />
        <span className="mono">{connected ? "watching" : "offline"}</span>
        <span className="sr">: {connected ? WATCHING : OFFLINE}</span>
      </span>
      <nav className="navs" aria-label="Sections">
        <Link to="/" aria-current={here("playtests")}>{ICONS.playtests}Playtests</Link>
        <Link to="/feedback" aria-current={here("feedback")}>
          {ICONS.feedback}Feedback
          {yours ? <span className="n" title={badge} aria-label={badge}>{yours}</span> : null}
        </Link>
        <Link to="/live" aria-current={here("live")}>{ICONS.live}Live</Link>
      </nav>
      {/* A label, not a heading: the page's h1 comes first in the heading order; the nav takes its name from it (D43). */}
      <h2 id="runs-h" role="none">Runs</h2>
      <nav className="runs" aria-labelledby="runs-h">
        {runs.map((r) => {
          // The row's label and state come from the model, the same as the runs strip under 900 px (D43).
          const row = m.runRow(r);
          return (
            <Link key={r.id} to="/runs/$runId" params={{ runId: r.id }} aria-current={r.id === runId ? "page" : undefined} title={r.id} className={row.aborted ? "aborted" : undefined}>
              <span className="when">{row.when}{row.retest && <span className="tag">retest</span>}</span>
              <span className="flow">{row.flow}</span>
              <Pips session={r.session} />
            </Link>
          );
        })}
        {index && !runs.length && <span className="meta" style={{ padding: "0 10px" }}>No runs yet.</span>}
      </nav>
      <div className="end">
        {/* Under 900 px only the ? shows, so the top bar stays one row; the name stays "Help and keys". */}
        <button type="button" className="helpbtn" onClick={onHelp} aria-label="Help and keys" aria-keyshortcuts="?" title="Help and keys (?)">
          <span className="hl">Help and keys</span> <kbd aria-hidden="true">?</kbd>
        </button>
      </div>
    </aside>
  );
}

// The one copy control (D43), wherever the studio copies something. The button says "Copied" in place without
// changing width. The note says whether the copy worked: "Copied" and the next step (when there is one) after a copy
// that worked; when the browser refuses (a page without focus, a denied permission), one sentence and the text in a
// readable box, already selected. Several buttons can share one note (onCopy, then <CopyNote> where it belongs); a
// button without onCopy keeps its own note, right after it.
export type Copy = { what: string; ok: boolean; text: string };
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export function CopyButton({ text, label, what = "", className = "", ariaLabel, btnRef, onCopy, next }: {
  text: string;
  label: string;
  what?: string;
  className?: string;
  ariaLabel?: string;
  btnRef?: Ref<HTMLButtonElement>;
  onCopy?: (c: Copy) => void;
  next?: ReactNode;
}) {
  const [flash, setFlash] = useState(false);
  const [own, setOwn] = useState<Copy>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const report = (c: Copy) => (onCopy ? onCopy(c) : setOwn(c));
  const click = () => {
    const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    done.then(
      () => {
        setFlash(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setFlash(false), 1200);
        report({ what, ok: true, text });
      },
      () => report({ what, ok: false, text }),
    );
  };
  return (
    <>
      <button ref={btnRef} type="button" className={`btn copybtn ${className}`} onClick={click} aria-label={ariaLabel}>
        <span data-on={!flash}>{label}</span>
        <span data-on={flash} aria-hidden="true">Copied</span>
      </button>
      {!onCopy && <CopyNote copy={own}>{next}</CopyNote>}
    </>
  );
}
export function CopyNote({ copy, children }: { copy?: Copy; children?: ReactNode }) {
  const said = copy && (copy.ok ? children : `The browser did not allow the copy. The text is selected below: press ${isMac() ? "⌘C" : "Ctrl+C"} to copy it.`);
  return (
    // Out of the flow while it shows nothing, so an empty note takes no room in a row of controls.
    <div className={`copynote ${said ? "" : "quiet"}`}>
      <p className="nextstep" aria-live="polite">
        {copy?.ok && <span className="sr">Copied. </span>}
        {said}
      </p>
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
  return <textarea ref={ref} className="byhand" readOnly rows={text.length > 80 ? 5 : 1} value={text} aria-label="The text to copy" onFocus={(e) => e.currentTarget.select()} />;
}

// An empty page: the crab, its heading and what to do next.
export const Vacant = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="vacant page">
    <Crab />
    <h1>{title}</h1>
    {children}
  </div>
);

// The help sheet (D42, D44): the words from the glossary and what feedback is beside the keys, so both show without
// scrolling at 1440 x 900; the single-key switch heads the keys. Opened by ? or the sidebar.
const REPO = "https://github.com/TheClaessens/jeyna";
// The keys of each page, as the pages and the capture overlay define them (run.tsx, finding.tsx, feedback.tsx,
// capture.tsx, overlay/Overlay.tsx, overlay/inject.tsx). A key added there is added here.
const KEYS = (mac: boolean): [string, [string[], string][]][] => {
  const [alt, shift, cmd] = mac ? ["⌥", "⇧", "⌘"] : ["Alt", "Shift", "Ctrl"];
  const combo = (...k: string[]) => k.join(mac ? "" : " ");
  return [
    ["Everywhere", [
      [["?"], "This sheet; Esc closes it"],
      [["Tab"], "From the top of a page, the first stop is Skip to content. On a finding or a feedback item, the next stop after the heading is its bar"],
      [["Esc"], "Dismiss a toast that has the focus"],
    ]],
    ["A run", [
      [["c"], "Copy for Claude: the problem the lead says to fix first"],
      [["a"], "Copy the open problems shown for Claude"],
      [["j", "k"], "Next and previous problem"],
      [["Enter"], "Open the problem that has the focus"],
    ]],
    ["A finding", [
      [["c"], "Copy for Claude"],
      [["r"], "Copy retest"],
      [["t"], "On a fixed finding: switch between Then and Now"],
      [["j", "k"], "Next and previous problem of the run"],
      [["Esc"], "Back to the run, on this problem's card"],
    ]],
    ["Feedback", [
      [["j", "k"], "Next and previous item, in reading order"],
      [["Enter"], "Open the item that has the focus"],
    ]],
    ["A feedback item", [
      [["d"], `Mark done, under ${STATE.processed}; then the next change to check opens`],
      [["j", "k"], "Next and previous item in the same column"],
      [["Esc"], "Back to Feedback; first closes the ⋯ menu"],
      [["←", "→", "Home", "End"], "Step through a recording's frames, on its frame strip"],
    ]],
    ["Selecting a region, on a screenshot or in the app window", [
      [["A"], "Select the whole screenshot or app window; a click does the same"],
      [["←", "↑", "→", "↓"], `Move the selection when it has the focus; with ${shift}, 10 px at a time`],
      [[alt, "←", "↑", "→", "↓"], "Resize the selection"],
      [["↩"], "On the selection: to the text box. For a recording: Start recording"],
      [[combo(cmd, "↩")], "Save"],
      [["Esc"], "Cancel; asks first when you have written something"],
    ]],
    ["The app window you open from Live", [
      [[combo(alt, shift, "S")], "Snap"],
      [[combo(alt, shift, "R")], "Record; the same keys stop it"],
    ]],
  ];
};
export function HelpSheet({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const mac = isMac();
  const on = useLetters();
  const close = () => dialog.current?.close();
  return (
    // Keys stay in the sheet: the pages behind listen on window for j, k and Esc. A click on the backdrop closes it.
    <dialog ref={dialog} className="help" aria-labelledby="help-h" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="in">
        <header>
          <h2 id="help-h">Help</h2>
          <button type="button" className="btn ghost" onClick={close}>Close <kbd>Esc</kbd></button>
        </header>
        <div className="helpbody">
          {/* The words first, for a first-time reader; at 1440 x 900 they sit beside the keys, above the fold (D44). */}
          <section className="wordset" aria-labelledby="words-h">
            <h3 id="words-h">Words</h3>
            <dl className="words">
              <dt>Flow</dt><dd>A named set of scenarios for one area of your app, in <code>.jeyna/flows/</code>.</dd>
              <dt>Scenario</dt><dd>One named path through a flow, with the Pass line its cases are judged by.</dd>
              <dt>Guided</dt><dd>A run whose scenarios come from a flow; an exploratory run takes them from your prompt.</dd>
              <dt>Case</dt><dd>One scenario at one viewport, played in its own browser.</dd>
              <dt>Verdict</dt><dd>How a case went: pass, fail, blocked or skipped.</dd>
              <dt>Tester</dt><dd>The subagent that plays one scenario, case by case.</dd>
              <dt>Finding</dt><dd>One thing a tester saw go wrong: a markdown file with its screenshots.</dd>
              <dt>Problem</dt><dd>A finding with its duplicates folded under it, shown as one card on a run.</dd>
              <dt>Retest</dt><dd>A run that plays one finding again, started with <code>/jeyna:playtest PT-…</code>; a pass marks it fixed.</dd>
              <dt>Feedback item</dt><dd>A snap or recording plus what should change: {STATE.open}, then {STATE.processed}, then {STATE.closed}.</dd>
              <dt>Watching</dt><dd>{WATCHING} Offline: {OFFLINE}</dd>
            </dl>
            <h3>Feedback</h3>
            <p className="said">
              Snap or record your app on Live, or snap part of a finding's screenshot, and write what should change. Then hand the
              list to Claude with <code>/jeyna:feedback</code>; <code>/jeyna:feedback-next</code> hands over only the oldest.
            </p>
          </section>
          {/* Every key the studio has, by page (D42). A page's keys work when no text field has the focus; the letters
              only while the switch is on (D44). */}
          <section className="keyside" aria-label="Keys">
            <label className="switch">
              <input type="checkbox" role="switch" checked={on} onChange={(e) => setLetters(e.target.checked)} aria-describedby="switch-said" />
              <span>Single-key shortcuts</span>
            </label>
            <p id="switch-said" className="meta">
              {on ? "On: the letter keys below act when no text field has the focus." : "Off: the letter keys do nothing. ?, Esc, Enter and Tab still work."}
            </p>
            <div className="keygrid">
              {KEYS(mac).map(([where, rows]) => (
                <section key={where} className="keyset">
                  <h3>{where}</h3>
                  <dl>
                    {rows.map(([keys, what]) => (
                      <span key={what} style={{ display: "contents" }}>
                        <dt>{keys.map((k, i) => <kbd key={i}>{k}</kbd>)}</dt>
                        <dd>{what}</dd>
                      </span>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </section>
        </div>
        {/* last, so Tab goes from Close to the switch */}
        <p className="meta">
          More in the <a className="link" href={`${REPO}#readme`} target="_blank" rel="noreferrer">README</a> and the{" "}
          <a className="link" href={`${REPO}/blob/main/GLOSSARY.md`} target="_blank" rel="noreferrer">glossary</a> on GitHub.
        </p>
      </div>
    </dialog>
  );
}
