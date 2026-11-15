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
import { nextToCheck, STATE, turn } from "./derive.js";
import { evidenceUrl } from "./run.js";
import { type Copy, CopyButton, CopyNote, useMedia, Vacant } from "./ui.js";

type Column = "todo" | "processed" | "closed";
// A broken item always shows, under Waiting on Claude, so it gets fixed.
const columnOf = (i: FeedbackItem): Column =>
  !i.front || i.front.status === "open" ? "todo" : i.front.status === "processed" ? "processed" : "closed";
const COLUMNS: { key: Column; title: string; small?: string; empty: string; said: string }[] = [
  { key: "todo", title: STATE.open, small: "newest first", empty: "Nothing waits on Claude", said: "What you snap or record lands here. Hand it to Claude with the command above." },
  { key: "processed", title: STATE.processed, empty: "Nothing to check", said: "Items land here once Claude has worked on them. Check each change in your app, then mark it done." },
  { key: "closed", title: STATE.closed, small: "done or won't fix", empty: "Nothing closed", said: "Items you mark done, or won't fix, end up here." },
];
const titleOf = (c: Column) => COLUMNS.find((x) => x.key === c)!.title;
// Beside a terminal (under 900 px) the developer's own column comes first (D42).
const NARROW = "(max-width: 900px)";
const NARROW_ORDER = [COLUMNS[1], COLUMNS[0], COLUMNS[2]];
const newestFirst = (items: FeedbackItem[]) => [...items].reverse();
const when = (iso: string) => `${m.day(iso)}, ${m.hm(iso)}`;
const statusWord = (s: FeedbackStatus) => (s === "wontfix" ? "won't fix" : s);
// feedbackApi's errors already say what happened and what to do (D42).
const reason = (e: unknown) => (e as Error).message;

// Mark done confirms with an undo: the toast holds the ids, and Undo puts them back under Check Claude's change, Claude's
// note kept (D42). Module state, rendered once in the shell, so the toast outlives the move to the next item. `next`
// says where an item page went after it: the next change to check, or null for the board (D43).
let lastDone: { ids: string[]; next?: string | null; error?: string } | null = null;
const doneSubs = new Set<() => void>();
function setDone(next: typeof lastDone) {
  lastDone = next;
  for (const s of doneSubs) s();
}
const useDone = () =>
  useSyncExternalStore(
    (cb) => {
      doneSubs.add(cb);
      return () => doneSubs.delete(cb);
    },
    () => lastDone,
  );
async function markDone(ids: string[], next?: string | null) {
  for (const id of ids) await feedbackApi("PATCH", id, { status: "done" });
  setDone({ ids, next });
}

// Where the focus goes when the toast leaves while holding it: the next thing to do on the page under it. The item's
// Mark done, else the first tile's, else the page heading (D43).
function settle() {
  const main = document.getElementById("main");
  const to = main?.querySelector<HTMLElement>(".fbar .acts .btn.primary") ?? main?.querySelector<HTMLElement>(".fb .act .btn") ?? main?.querySelector<HTMLElement>("h1");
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
  const done = useDone();
  const navigate = useNavigate();
  const onItem = useLocation({ select: (l) => l.pathname.startsWith("/feedback/") });
  const box = useRef<HTMLDivElement>(null);
  const said = useId();
  const leave = () => {
    const held = !!box.current?.contains(document.activeElement);
    setDone(null);
    if (held) settleSoon();
  };
  const { props, dismiss } = useLinger(box, 10_000, leave, done);
  if (!done) return null;
  const what = done.ids.length === 1 ? `${done.ids[0]} marked done.` : `${done.ids.length} items marked done.`;
  const then = done.next ? ` Now showing ${done.next}, the next change to check.` : done.next === null ? " Nothing else to check, so you are back on the board." : "";
  // Undo on an item page goes back to the item, to check it again; on the board the focus goes to the first Mark done.
  const undo = () =>
    Promise.all(done.ids.map((id) => feedbackApi("PATCH", id, { status: "processed" }))).then(
      () => {
        setDone(null);
        if (onItem && done.ids.length === 1) navigate({ to: "/feedback/$feedbackId", params: { feedbackId: done.ids[0] } });
        else settleSoon();
      },
      (e) => setDone({ ...done, error: reason(e) }),
    );
  return (
    <div className="toast" role="status" ref={box} {...props}>
      <span id={said} className="msg">{done.error ?? what + then}</span>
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
    <Link to="/feedback/$feedbackId" params={{ feedbackId: item.id }} className={row ? "fb row" : undefined}>
      <span className="shot">
        {f ? <img src={captureUrl(f.frames[0].file)} alt="" loading="lazy" /> : <span aria-hidden="true">⚠</span>}
        {f && !row && <Kind item={item} cls="rec" />}
      </span>
      <span className="body">
        <span className="t">{item.text.split("\n")[0] || item.id}</span>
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
  if (row) return link;
  return (
    <div className="fb">
      {link}
      {f?.status === "processed" && (
        <div className="act">
          <button type="button" className="btn" onClick={() => (setError(""), markDone([item.id]).catch((e) => setError(reason(e))))}>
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
      </header>
      {col.key === "processed" && items.length > 1 && (
        <button type="button" className="btn allchecked" onClick={() => (setError(""), markDone(items.map((i) => i.id)).catch((e) => setError(reason(e))))}>
          Mark all {items.length} done
        </button>
      )}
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
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "j" && e.key !== "k") || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "") || document.querySelector("dialog[open]")) return;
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

  if (!index.feedback.length) {
    const run = index.runs.find((r) => r.findings.length);
    return (
      <>
        <Vacant title="No feedback yet">
          <p>
            You give feedback in two places. On <Link to="/live" className="link">Live</Link>, open your app and press <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌥⇧S" : "Alt Shift S"}</kbd> to snap what should change.
            Or open a finding{run && <> (for example on the <Link to="/runs/$runId" params={{ runId: run.id }} className="link">latest run</Link>)</>} and use
            "Give feedback on this screenshot", which works while your app is not running.
          </p>
          <p>Then hand it to Claude with <span className="mono">{prompt()}</span>.</p>
        </Vacant>
      </>
    );
  }
  const claude = items.some((i) => i.front?.status === "open");
  return (
    <>
      <section className="top" style={{ gap: 22 }}>
        <h1 className="h1">Feedback</h1>
        <p className="lead">Snap or record on <Link to="/live">Live</Link>, or snap part of a finding's screenshot, write what should change, then hand the list to Claude.</p>
        <p className="turn" role="status">{turn(items)}</p>
        <div className="prompt">
          <code>{prompt()}</code>
          <CopyButton text={prompt()} label="Copy prompt" className={claude ? "primary big" : "big"} next={PASTE} />
          <span className="meta"><span className="mono">/jeyna:feedback-next</span> takes only the oldest</span>
          <span className="grow" />
          <span className="meta khint"><kbd>j</kbd> <kbd>k</kbd> move, <kbd>Enter</kbd> opens</span>
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={!list} onClick={() => setView("tiles")}>Tiles</button>
            <button type="button" aria-pressed={list} onClick={() => setView("list")}>List</button>
          </div>
        </div>
      </section>
      <section ref={board} className={`board ${list ? "list" : ""}`} aria-label="Feedback items">
        {(narrow ? NARROW_ORDER : COLUMNS).map((c) => <Col key={c.key} col={c} items={items.filter((i) => columnOf(i) === c.key)} list={list} />)}
      </section>
    </>
  );
}

const EXPLAIN: Record<FeedbackStatus, string> = {
  open: `Copy the command and paste it in Claude Code. When Claude has made the change, this item moves to ${STATE.processed}.`,
  processed: "Check the change in your app. If it is right, mark it done. If not, send it back to Claude for another pass.",
  done: `${STATE.closed}: you marked this done. Reopen it if the problem comes back.`,
  wontfix: `${STATE.closed}: you let this one go. Reopen it to hand it to Claude again.`,
};

// The item's place, in the column names: a won't-fix item never reached Check Claude's change, so it skips that step.
function Steps({ status }: { status: FeedbackStatus }) {
  const steps: string[] = status === "wontfix" ? [STATE.open, `${STATE.closed}: won't fix`] : [STATE.open, STATE.processed, STATE.closed];
  const on = status === "open" ? 0 : status === "processed" ? 1 : steps.length - 1;
  return (
    <div className="steps3" role="group" aria-label={`Status: ${steps[on]}`}>
      {steps.map((w, n) => (
        <span key={w}>{/* a bar and the step after it wrap together */}
          {n > 0 && <span className="bar" />}
          <span className={n === on ? "on" : ""} aria-current={n === on ? "step" : undefined}>
            <span className="dot">{n + 1}</span>
            {w}
          </span>
        </span>
      ))}
    </div>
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
  useEffect(() => setText(item.text), [item.text]);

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
  const status = (s: FeedbackStatus) => act(() => feedbackApi("PATCH", item.id, { status: s }));
  // Mark done, then on to the next change to check, or back to the board when none is left; the toast says which (D43).
  const done = act(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const n = nextToCheck(index.feedback, item.id);
      await markDone([item.id], n?.id ?? null);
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
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "") || document.querySelector("dialog[open]")) return;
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
                    <button type="button" className="btn primary" onClick={done} aria-keyshortcuts="d">Mark done</button>
                    <kbd className="khint" title="Press d">d</kbd>
                  </span>
                  <button type="button" className="btn" onClick={status("open")}>Send back to Claude</button>
                </>
              )}
              {(fr.status === "done" || fr.status === "wontfix") && <button type="button" className="btn primary" onClick={status("open")}>Reopen</button>}
              {fr.status === "done" && <button type="button" className="btn" onClick={status("processed")}>Check it again</button>}
            </span>
          )}
          <span className="pager">
            {/* at phone width the stepper under the bar names the column */}
            <span className="meta">{at + 1} of {peers.length}<span className="pl"> · {titleOf(col)}</span></span>
            <button type="button" className="btn" aria-label="Previous (k)" aria-disabled={!prev} onClick={() => go(prev)}>↑</button>
            <button type="button" className="btn" aria-label="Next (j)" aria-disabled={!next} onClick={() => go(next)}>↓</button>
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
              <Steps status={fr.status} />
              <p className="meta">{EXPLAIN[fr.status]}</p>
              <div className="mono meta">
                {item.id} · {fr.capture} ·{" "}
                {fr.source === "live" ? (
                  <span title={fr.url}>Live</span>
                ) : fr.finding ? (
                  <Link to="/runs/$runId/findings/$findingId" params={{ runId: fr.run!, findingId: fr.finding }} className="link">{fr.finding}</Link>
                ) : (
                  <a href={evidenceUrl(fr.run!, fr.evidence!)} className="link">{fr.evidence}</a>
                )}{" "}
                · {when(fr.created)}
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
            <form className="fbnote" onSubmit={(e) => (e.preventDefault(), act(() => feedbackApi("PATCH", item.id, { text }))())}>
              <label htmlFor="fbtext">What should change</label>
              <textarea id="fbtext" value={text} readOnly={fr.status !== "open"} onChange={(e) => setText(e.target.value)} />
              {fr.status === "open" && (
                <div className="actions">
                  <button type="submit" className="btn" disabled={!dirty || !text.trim()}>Save text</button>
                  {dirty && <p className="meta" role="status">The text has changes you have not saved.</p>}
                </div>
              )}
            </form>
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
        {fr?.status === "processed" && <span><kbd>d</kbd> mark done</span>}
        <span><kbd>j</kbd> <kbd>k</kbd> next, previous in {titleOf(col)}</span>
        <span><kbd>Esc</kbd> back to Feedback</span>
      </footer>
    </>
  );
}
