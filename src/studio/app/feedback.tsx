// Studio · Feedback (D36): the board of every item in three columns (Waiting on Claude, Check Claude's change, Closed)
// as tiles or a list, with the prompt to hand Claude; and one item's page, where the developer edits the text while it
// is open, reads Claude's note, checks the work and marks it done (with an undo, D42) or sends it back, or lets it go.
import { Link, useBlocker, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { FeedbackItem, FeedbackStatus } from "../../feedback.js";
import { useLinger } from "../overlay/linger.js";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";
import { captureUrl, feedbackApi, Flipbook, PASTE, prompt } from "./capture.js";
import { afterTitle, type Before, changed, nextToCheck, STATE, textNote, turn, undoOf } from "./derive.js";
import { evidenceUrl } from "./run.js";
import { Check, type Copy, CopyButton, CopyNote, pageKey, useLetters, useMedia, Vacant } from "./ui.js";

type Column = "todo" | "processed" | "closed";
// A broken item always shows, under Waiting on Claude, so it gets fixed.
const columnOf = (i: FeedbackItem): Column =>
  !i.front || i.front.status === "open" ? "todo" : i.front.status === "processed" ? "processed" : "closed";
// One order at every width: the developer's own column first, then Claude's, then what is closed (D44; D42 did this
// under 900 px only).
const COLUMNS: { key: Column; title: string; small?: string; empty: string; said: string }[] = [
  { key: "processed", title: STATE.processed, empty: "Nothing to check", said: "Items land here once Claude has worked on them. Check each change in your app, then mark it done." },
  { key: "todo", title: STATE.open, small: "newest first", empty: "Nothing waits on Claude", said: "What you snap or record lands here. Hand it to Claude with the command above." },
  { key: "closed", title: STATE.closed, small: "done or won't fix", empty: "Nothing closed", said: "Items you mark done, or won't fix, end up here." },
];
const titleOf = (c: Column) => COLUMNS.find((x) => x.key === c)!.title;
// Beside a terminal (under 900 px) the board defaults to List (D42).
const NARROW = "(max-width: 900px)";
const newestFirst = (items: FeedbackItem[]) => [...items].reverse();
const when = (iso: string) => `${m.day(iso)}, ${m.hm(iso)}`;
const statusWord = (s: FeedbackStatus) => (s === "wontfix" ? "won't fix" : s);
// feedbackApi's errors already say what happened and what to do (D42).
const reason = (e: unknown) => (e as Error).message;

// Every status change confirms in a toast with Undo (D42 for Mark done, D44 for the rest): the toast holds each item's
// status and note from before, and Undo puts both back. Module state, rendered once in the shell, so the toast outlives
// the move to the next item. `next` says where an item page went after Mark done (D43).
type Shown = { before: Before[]; to: FeedbackStatus; next?: string | null; error?: string };
let lastChange: Shown | null = null;
const changeSubs = new Set<() => void>();
function setChange(next: Shown | null) {
  lastChange = next;
  for (const s of changeSubs) s();
}
const useChange = () =>
  useSyncExternalStore(
    (cb) => {
      changeSubs.add(cb);
      return () => changeSubs.delete(cb);
    },
    () => lastChange,
  );
async function setStatus(items: FeedbackItem[], to: FeedbackStatus, next?: string | null) {
  const before = items.map((i) => ({ id: i.id, status: i.front!.status, note: i.front!.note }));
  for (const i of items) await feedbackApi("PATCH", i.id, { status: to });
  setChange({ before, to, next });
}

// Where the focus goes when the toast leaves while holding it: the next thing to do on the page under it. The item's
// first action, else the first Mark done on the board, else the page heading (D43).
function settle() {
  const main = document.getElementById("main");
  const to = main?.querySelector<HTMLElement>(".fbar .acts .btn") ?? main?.querySelector<HTMLElement>(".fb .act .btn") ?? main?.querySelector<HTMLElement>("h1");
  if (to?.tagName === "H1") to.setAttribute("tabindex", "-1");
  to?.focus();
}
// settle() a frame later, and only if the focus is still on nothing then: by that frame a toast, a route change or the
// developer may have put it somewhere. Returns the cancel (D43).
function settleSoon() {
  const frame = requestAnimationFrame(() => {
    const at = document.activeElement;
    if (!at || at === document.body) settle();
  });
  return () => cancelAnimationFrame(frame);
}

// The save toast's behaviour (D42, useLinger): Undo takes the focus, the toast stays while it holds the focus or the
// pointer and goes 10 s after both leave; Esc dismisses it.
export function DoneToast() {
  const done = useChange();
  const navigate = useNavigate();
  const onItem = useLocation({ select: (l) => l.pathname.startsWith("/feedback/") });
  const box = useRef<HTMLDivElement>(null);
  const said = useId();
  const leave = () => {
    const held = !!box.current?.contains(document.activeElement);
    setChange(null);
    if (held) settleSoon();
  };
  const { props, dismiss } = useLinger(box, 10_000, leave, done);
  if (!done) return null;
  const ids = done.before.map((b) => b.id);
  // Undo on an item page goes back to the item; on the board the focus goes to the first Mark done. The index push may
  // land before this answer, so the item page's own settle has passed while the toast held the focus: settle here too.
  const undo = () =>
    Promise.all(done.before.map((b) => feedbackApi("PATCH", b.id, undoOf(b)))).then(
      () => {
        setChange(null);
        if (onItem && ids.length === 1) navigate({ to: "/feedback/$feedbackId", params: { feedbackId: ids[0] } });
        settleSoon();
      },
      (e) => setChange({ ...done, error: reason(e) }),
    );
  return (
    <div className="toast undo" role="status" ref={box} {...props}>
      <span id={said} className="msg">{done.error ?? changed({ ids, from: done.before[0].status, to: done.to, next: done.next })}</span>
      <button type="button" className="btn" onClick={undo} aria-describedby={said}>Undo</button>
      <button type="button" className="btn ghost" aria-label="Dismiss" onClick={dismiss}>×</button>
    </div>
  );
}

function Kind({ item, cls }: { item: FeedbackItem; cls: string }) {
  const f = item.front!;
  return f.capture === "recording" ? <span className={`${cls} r`}>{f.frames.length} frames</span> : <span className={cls}>snap</span>;
}

function Card({ item, row }: { item: FeedbackItem; row?: boolean }) {
  const f = item.front;
  const [error, setError] = useState("");
  const link = (
    <Link to="/feedback/$feedbackId" params={{ feedbackId: item.id }}>
      <span className="shot">
        {f ? <img src={captureUrl(f.frames[0].file)} alt="" loading="lazy" /> : <span aria-hidden="true">⚠</span>}
        {f && !row && <Kind item={item} cls="rec" />}
      </span>
      <span className="body">
        <span className="t" id={`t-${item.id}`}>{item.text.split("\n")[0] || item.id}</span>
        <span className="m">
          <span className="mono">{item.id}{f && f.status !== "open" && f.status !== "processed" ? ` · ${statusWord(f.status)}` : ""}</span>
          {f ? (
            <>
              {row && <Kind item={item} cls="kind" />}
              <span>{when(f.created)}</span>
            </>
          ) : (
            <span className="error">does not parse: {item.errors[0]}</span>
          )}
        </span>
      </span>
    </Link>
  );
  // A tile and a list row both carry Mark done while the item waits for a check (D44).
  return (
    <div className={row ? "fb row" : "fb"}>
      {link}
      {f?.status === "processed" && (
        <div className="act">
          <button type="button" className="btn" aria-describedby={`t-${item.id}`} onClick={() => (setError(""), setStatus([item], "done").catch((e) => setError(reason(e))))}>
            Mark done
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}

const SHOWN = 6;
function Col({ col, items, list }: { col: (typeof COLUMNS)[number]; items: FeedbackItem[]; list: boolean }) {
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");
  const shown = list || all || col.key !== "todo" ? items : items.slice(0, SHOWN);
  return (
    <div className={`col ${col.key}`}>
      <header>
        <span className="px">{items.length}</span><h2>{col.title}</h2>{col.small && <small>{col.small}</small>}
        {/* on the heading's row, so it costs the column no height (D44) */}
        {col.key === "processed" && items.length > 1 && (
          <button type="button" className="btn allchecked" onClick={() => (setError(""), setStatus(items, "done").catch((e) => setError(reason(e))))}>
            Mark all {items.length} done
          </button>
        )}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {!items.length ? (
        <div className="vacant"><b>{col.empty}</b>{col.said}</div>
      ) : list ? (
        <div className="rows">{shown.map((i) => <Card key={i.id} item={i} row />)}</div>
      ) : (
        <div className={`cards ${col.key === "todo" ? "" : "one"}`}>{shown.map((i) => <Card key={i.id} item={i} />)}</div>
      )}
      {shown.length < items.length && (
        <button type="button" className="btn ghost" style={{ alignSelf: "center" }} onClick={() => setAll(true)}>{items.length - shown.length} more</button>
      )}
    </div>
  );
}

export function FeedbackListScreen({ index }: { index: StudioIndex }) {
  const { view } = useSearch({ strict: false }) as { view?: "list" | "tiles" };
  const navigate = useNavigate();
  const narrow = useMedia(NARROW);
  const list = view === "list" || (view !== "tiles" && narrow);
  const items = newestFirst(index.feedback);
  const board = useRef<HTMLElement>(null);
  const setView = (v: "list" | "tiles") => navigate({ to: "/feedback", search: { view: v }, replace: true } as never);

  // j / k move the focus across the tiles or rows, in reading order; Enter opens the focused one (it is a link).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "j" && e.key !== "k") || !pageKey(e)) return;
      const links = [...(board.current?.querySelectorAll<HTMLAnchorElement>(".fb > a, a.fb") ?? [])];
      if (!links.length) return;
      const at = links.indexOf(document.activeElement as HTMLAnchorElement);
      const to = at < 0 ? 0 : Math.max(0, Math.min(links.length - 1, at + (e.key === "j" ? 1 : -1)));
      links[to].focus();
      links[to].scrollIntoView({ block: "nearest" });
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The first day: what feedback is and where it comes from, said once here and in the help sheet, not on every visit
  // (D44). The key for a snap is on Live, where the window is.
  if (!index.feedback.length) {
    const run = index.runs.find((r) => r.findings.length);
    return (
      <Vacant title="No feedback yet">
        <p>
          Snap or record your app on <Link to="/live" className="link">Live</Link>, or snap part of a finding's screenshot
          {run && <> on the <Link to="/runs/$runId" params={{ runId: run.id }} className="link">latest run</Link></>}, and write what should change.
          Then hand the list to Claude with <span className="mono">{prompt()}</span>.
        </p>
      </Vacant>
    );
  }
  const claude = items.some((i) => i.front?.status === "open");
  // A daily page: the title, whose turn it is, the command and the view. What feedback is lives in the empty state and
  // the help sheet (D44).
  return (
    <>
      <section className="top fbtop">
        <div className="fbhd">
          <h1 className="h1">Feedback</h1>
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={!list} onClick={() => setView("tiles")}>Tiles</button>
            <button type="button" aria-pressed={list} onClick={() => setView("list")}>List</button>
          </div>
        </div>
        <p className="turn" role="status">{turn(items)}</p>
        <div className="prompt">
          <code>{prompt()}</code>
          <CopyButton text={prompt()} label="Copy prompt" className={claude ? "primary" : ""} next={PASTE} />
        </div>
      </section>
      <section ref={board} className={`board ${list ? "list" : ""}`} aria-label="Feedback items">
        {COLUMNS.map((c) => <Col key={c.key} col={c} items={items.filter((i) => columnOf(i) === c.key)} list={list} />)}
      </section>
    </>
  );
}

const EXPLAIN: Record<FeedbackStatus, string> = {
  open: `Copy the command and paste it in Claude Code. When Claude has made the change, this item moves to ${STATE.processed}.`,
  processed: "Check the change in your app. If it is right, mark it done. If not, send it back to Claude for another pass.",
  done: "Reopen it if the problem comes back.",
  wontfix: "Reopen it to hand it to Claude again.",
};
// A closed item is off the way, so it says so in one line instead of a stepper (D44). The file records no closing date.
const CLOSED: Partial<Record<FeedbackStatus, string>> = { done: `${STATE.closed}. You marked this done.`, wontfix: `${STATE.closed}. You marked this won't fix.` };

// The item's place on its way, in the column names: each step a dot over its name, so the steps stay one row and a
// long name wraps under its own dot (D44).
function Steps({ status }: { status: FeedbackStatus }) {
  const steps = [STATE.open, STATE.processed, STATE.closed];
  const on = status === "open" ? 0 : 1;
  return (
    <ol className="steps3" aria-label={`Status: ${steps[on]}`}>
      {steps.map((w, n) => (
        <li key={w} className={n === on ? "on" : ""} aria-current={n === on ? "step" : undefined}>
          <span className="dot">{n + 1}</span>
          <span>{w}</span>
        </li>
      ))}
    </ol>
  );
}

export function FeedbackScreen({ index, item }: { index: StudioIndex; item: FeedbackItem }) {
  const navigate = useNavigate();
  const fr = item.front;
  const [text, setText] = useState(item.text);
  const [error, setError] = useState("");
  const [source, setSource] = useState(false);
  const [copied, setCopied] = useState<Copy>();
  const menu = useRef<HTMLDetailsElement>(null);
  const busy = useRef(false);
  const letters = useLetters();
  // The text last saved here, for the "Saved" line; another item starts with none.
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => setText(item.text), [item.text]);
  useEffect(() => setSaved(null), [item.id]);
  const rest = afterTitle(item.text);

  // An unsaved edit to the text holds every way off the page (links, j / k, Esc, a reload) until the developer agrees.
  const dirty = fr?.status === "open" && text.trim() !== item.text.trim();
  useBlocker({ shouldBlockFn: () => !confirm(`Leave ${item.id} without saving? Your edit to the text is lost.`), disabled: !dirty, enableBeforeUnload: dirty });

  // A status change swaps the bar's buttons, and the one pressed goes with them: put the focus on the item's next
  // action rather than leave it on the page body (D43). Only a change of this item's status counts, not opening another
  // item, and the decision is made at frame time (settleSoon), cancelled if the page changes first.
  const was = useRef({ id: item.id, status: fr?.status });
  useEffect(() => {
    const before = was.current;
    was.current = { id: item.id, status: fr?.status };
    if (before.id !== item.id || before.status === fr?.status) return;
    return settleSoon();
  }, [item.id, fr?.status]);

  const col = columnOf(item);
  const peers = newestFirst(index.feedback).filter((i) => columnOf(i) === col);
  const at = peers.findIndex((i) => i.id === item.id);
  const prev = peers[at - 1];
  const next = peers[at + 1];
  const go = (i?: FeedbackItem) => i && navigate({ to: "/feedback/$feedbackId", params: { feedbackId: i.id } });

  const act = (f: () => Promise<unknown>) => () => {
    setError("");
    f().catch((e) => setError(reason(e)));
  };
  // Every change confirms in the toast with Undo (D44).
  const status = (s: FeedbackStatus) => act(() => setStatus([item], s));
  // Mark done, then on to the next change to check, or back to the board when none is left; the toast says which (D43).
  const done = act(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const n = nextToCheck(index.feedback, item.id);
      await setStatus([item], "done", n?.id ?? null);
      if (n) navigate({ to: "/feedback/$feedbackId", params: { feedbackId: n.id } });
      else navigate({ to: "/feedback" });
    } finally {
      busy.current = false;
    }
  });
  const remove = act(async () => {
    if (!confirm(`Delete ${item.id} and its capture? This cannot be undone.`)) return;
    await feedbackApi("DELETE", item.id);
    navigate({ to: "/feedback" });
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!pageKey(e)) return;
      if (e.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      } else if (e.key === "j" && next) go(next);
      else if (e.key === "k" && prev) go(prev);
      else if (e.key === "d" && fr?.status === "processed") done();
      else if (e.key === "Escape") navigate({ to: "/feedback" });
      else return;
      e.preventDefault();
    };
    // A click anywhere outside the ⋯ menu closes it.
    const onDown = (e: PointerEvent) => menu.current?.open && !menu.current.contains(e.target as Node) && (menu.current.open = false);
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  });

  // Where to see Claude's change: the page the snap was taken on, else the app (feedback on evidence has no page).
  const where = fr?.url ?? index.app?.url;
  const route = fr?.url && index.app && fr.url.startsWith(index.app.url) ? fr.url.slice(index.app.url.replace(/\/$/, "").length) || "/" : fr?.url;
  const title = (
    <h1 className="fbtitle">
      <span className="sr">{item.id}: </span>
      {item.text.split("\n")[0] || item.id}
    </h1>
  );

  return (
    <>
      {/* The bar, kept in view like a finding's (D42): back, the item's actions, its place in the column, ⋯ (D43). */}
      <div className="fbar">
        <nav className="fnav" aria-label="Feedback navigation">
          <Link to="/feedback" className="back">← Feedback</Link>
          <span className="grow" />
          {fr && (
            <span className="acts">
              {fr.status === "open" && <CopyButton text={prompt(item.id)} label={`Copy ${prompt(item.id)}`} className="primary" onCopy={setCopied} />}
              {fr.status === "processed" && (
                <>
                  <span className="act">
                    <button type="button" className="btn primary" onClick={done} aria-keyshortcuts={letters ? "d" : undefined}>Mark done</button>
                    <kbd className="khint" title="Press d">d</kbd>
                  </span>
                  <button type="button" className="btn" onClick={status("open")}>Send back to Claude</button>
                </>
              )}
              {/* a closed item is quiet: plain buttons, nothing to do unless it comes back (D44) */}
              {(fr.status === "done" || fr.status === "wontfix") && <button type="button" className="btn" onClick={status("open")}>Reopen</button>}
              {fr.status === "done" && <button type="button" className="btn" onClick={status("processed")}>Check it again</button>}
            </span>
          )}
          <span className="pager">
            {/* at phone width the stepper under the bar names the column */}
            <span className="meta">{at + 1} of {peers.length}<span className="pl"> · {titleOf(col)}</span></span>
            <button type="button" className="btn" aria-label={letters ? "Previous (k)" : "Previous"} aria-disabled={!prev} onClick={() => go(prev)}>↑</button>
            <button type="button" className="btn" aria-label={letters ? "Next (j)" : "Next"} aria-disabled={!next} onClick={() => go(next)}>↓</button>
          </span>
          <details ref={menu} className="menu" onClick={(e) => e.target instanceof HTMLButtonElement && e.currentTarget.removeAttribute("open")}>
            <summary className="btn ghost" aria-label="More: won't fix, delete, source">⋯</summary>
            <div className="pop">
              {fr && (fr.status === "open" || fr.status === "processed") && <button type="button" onClick={status("wontfix")}>Won't fix</button>}
              <button type="button" onClick={() => setSource(!source)}>{source ? "Hide source" : "View source"}</button>
              <button type="button" className="danger" onClick={remove}>Delete</button>
            </div>
          </details>
        </nav>
        {fr?.status === "open" && <CopyNote copy={copied}>{PASTE}</CopyNote>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>

      {!fr && title}
      {!!item.errors.length && (
        <section className="attention" aria-label="Needs attention">
          <h2>Needs attention <span>.jeyna/feedback/{item.path}</span></h2>
          <ul>{item.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </section>
      )}

      {/* The words first, the capture after: under 900 px the page reads title and state, Claude's change, the text,
          then the capture capped at half the window (D43). Above, the capture is the left column. */}
      {fr && (
        <section className="item">
          <div className="side2">
            <header className="fbhead">
              {title}
              {CLOSED[fr.status] ? (
                <p className="closedline">{fr.status === "done" && <Check />}{CLOSED[fr.status]}</p>
              ) : (
                <Steps status={fr.status} />
              )}
              <p className="meta">{EXPLAIN[fr.status]}</p>
              <div className="mono meta">
                {item.id} · {fr.capture} ·{" "}
                {fr.source === "live" ? (
                  <span title={fr.url}>Live</span>
                ) : fr.finding ? (
                  <Link to="/runs/$runId/findings/$findingId" params={{ runId: fr.run!, findingId: fr.finding }} className="link">{fr.finding}</Link>
                ) : (
                  // a retest's screenshot names no finding of its run (D44): the run it came from, then the screenshot
                  <>
                    <Link to="/runs/$runId" params={{ runId: fr.run! }} className="link">{fr.run}</Link> ·{" "}
                    <a href={evidenceUrl(fr.run!, fr.evidence!)} className="link">{fr.evidence}</a>
                  </>
                )}{" "}
                · <span className="nowrap">{when(fr.created)}</span>
              </div>
            </header>
            {(fr.status === "processed" || fr.status === "done") && (
              <section className="claude" aria-labelledby="claude-h">
                <h2 id="claude-h">What Claude changed</h2>
                <p>{fr.note ?? "Claude left no note on this item."}</p>
                {where && (
                  <a className="link" href={where} target="_blank" rel="noreferrer">
                    {route ? <>Open <span className="mono">{route}</span> in your app</> : "Open your app"}
                  </a>
                )}
              </section>
            )}
            {fr.status === "open" ? (
              <form className="fbnote" onSubmit={(e) => (e.preventDefault(), act(() => feedbackApi("PATCH", item.id, { text }).then(() => setSaved(text)))())}>
                <label htmlFor="fbtext">What should change</label>
                <textarea id="fbtext" value={text} onChange={(e) => setText(e.target.value)} />
                <div className="actions">
                  <button type="submit" className="btn" disabled={!dirty || !text.trim()}>Save text</button>
                  {/* always there, so a screen reader hears "Saved" as well as the unsaved warning (D44) */}
                  <p className="meta" role="status">{textNote({ text, stored: item.text, saved, path: item.path })}</p>
                </div>
              </form>
            ) : (
              // Text that can no longer change reads as text; the title already says its first line (D44).
              rest && (
                <section className="fbnote" aria-labelledby="fbtext-h">
                  <h2 id="fbtext-h">What should change</h2>
                  <p className="fbtext">{rest}</p>
                </section>
              )
            )}
          </div>
          <figure className="stage">
            {fr.capture === "recording" ? (
              <Flipbook frames={fr.frames} alt={item.id} />
            ) : (
              <>
                <a href={captureUrl(fr.frames[0].file)} target="_blank" rel="noreferrer" title="Open full size in a new tab">
                  <img src={captureUrl(fr.frames[0].file)} alt={`Capture of ${item.id} (opens full size in a new tab)`} />
                </a>
                <figcaption className="cap"><span>snap</span><a href={captureUrl(fr.frames[0].file)} target="_blank" rel="noreferrer">Open full size ↗</a></figcaption>
              </>
            )}
          </figure>
        </section>
      )}
      {(source || !fr) && <pre className="source">{item.source}</pre>}
      <footer className="meta keysfoot khint">
        {fr?.status === "processed" && <span className="lk"><kbd>d</kbd> mark done</span>}
        <span className="lk"><kbd>j</kbd> <kbd>k</kbd> next, previous in {titleOf(col)}</span>
        <span><kbd>Esc</kbd> back to Feedback</span>
      </footer>
    </>
  );
}
