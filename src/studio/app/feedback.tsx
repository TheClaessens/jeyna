// Studio · Feedback (D36): the board of every item in three columns (To do, Claude did it, Closed) as tiles or a list,
// with the prompt to hand Claude; and one item's page, where the developer edits the text while it is open, reads
// Claude's note, checks the work and marks it done (with an undo, D42), or lets it go.
import { Link, useBlocker, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FeedbackItem, FeedbackStatus } from "../../feedback.js";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";
import { captureUrl, feedbackApi, Flipbook, prompt } from "./capture.js";
import { yourTurn } from "./derive.js";
import { evidenceUrl } from "./run.js";
import { CopyButton, useMedia, Vacant } from "./ui.js";

type Column = "todo" | "processed" | "closed";
// A broken item always shows, in To do, so it gets fixed.
const columnOf = (i: FeedbackItem): Column =>
  !i.front || i.front.status === "open" ? "todo" : i.front.status === "processed" ? "processed" : "closed";
const COLUMNS: { key: Column; title: string; small: string; empty: string; said: string }[] = [
  { key: "todo", title: "To do", small: "newest first", empty: "Nothing to do", said: "What you snap or record lands here for Claude." },
  { key: "processed", title: "Claude did it", small: "your turn", empty: "Nothing to check", said: "Items land here once Claude has worked on them. You check each one and mark it done." },
  { key: "closed", title: "Closed", small: "done or won't fix", empty: "Nothing closed", said: "Items you mark done, or won't fix, end up here." },
];
// Beside a terminal (under 900 px) the developer's own column comes first (D42).
const NARROW = "(max-width: 900px)";
const NARROW_ORDER = [COLUMNS[1], COLUMNS[0], COLUMNS[2]];
const newestFirst = (items: FeedbackItem[]) => [...items].reverse();
const when = (iso: string) => `${m.day(iso)}, ${m.hm(iso)}`;
const statusWord = (s: FeedbackStatus) => (s === "wontfix" ? "won't fix" : s);
// fetch's own words for a sidecar that is gone are "Failed to fetch"; say what happened and what to do.
const reason = (e: unknown) =>
  e instanceof TypeError ? "I could not reach the studio sidecar. Run /jeyna:studio again, then retry." : (e as Error).message;

// "Checked: done" confirms with an undo for a while: the toast holds the ids, and Undo puts them back to processed,
// Claude's note kept (D42). Module state, so the toast outlives a move between the board and an item.
let lastDone: { ids: string[]; error?: string } | null = null;
let doneTimer: ReturnType<typeof setTimeout> | undefined;
const doneSubs = new Set<() => void>();
function setDone(next: typeof lastDone) {
  lastDone = next;
  clearTimeout(doneTimer);
  if (next && !next.error) doneTimer = setTimeout(() => setDone(null), 10_000);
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
async function markDone(ids: string[]) {
  for (const id of ids) await feedbackApi("PATCH", id, { status: "done" });
  setDone({ ids });
}

function DoneToast() {
  const done = useDone();
  if (!done) return null;
  const what = done.ids.length === 1 ? `${done.ids[0]} is done.` : `${done.ids.length} items are done.`;
  const undo = () =>
    Promise.all(done.ids.map((id) => feedbackApi("PATCH", id, { status: "processed" }))).then(
      () => setDone(null),
      (e) => setDone({ ...done, error: reason(e) }),
    );
  return (
    <div className="toast" role="status">
      <span>{done.error ?? what}</span>
      <button type="button" className="btn" onClick={undo}>Undo</button>
      <button type="button" className="btn ghost" aria-label="Dismiss" onClick={() => setDone(null)}>Dismiss</button>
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
            Checked: done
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
        <span className="px">{items.length}</span><h2>{col.title}</h2><small>{col.small}</small>
      </header>
      {col.key === "processed" && items.length > 1 && (
        <button type="button" className="btn allchecked" onClick={() => (setError(""), markDone(items.map((i) => i.id)).catch((e) => setError(reason(e))))}>
          All {items.length} checked: done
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

// Who each item waits on, in a sentence: the developer's turn first.
function turn(items: FeedbackItem[]) {
  const broken = items.filter((i) => !i.front).length;
  const check = yourTurn(items) - broken;
  const claude = items.filter((i) => i.front?.status === "open").length;
  const yours = [check && `${m.plural(check, "item")} ${check === 1 ? "waits" : "wait"} for your check`, broken && `${m.plural(broken, "file")} ${broken === 1 ? "does" : "do"} not parse; fix or delete ${broken === 1 ? "it" : "them"}`].filter(Boolean);
  return `${yours.length ? yours.join(", and ") : "Nothing waits on you"}. ${claude ? `${claude} ${claude === 1 ? "waits" : "wait"} on Claude.` : "Nothing waits on Claude."}`;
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
        <DoneToast />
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
          <CopyButton text={prompt()} label="Copy prompt" className={claude ? "primary big" : "big"} />
          <span className="meta"><span className="mono">/jeyna:feedback-next</span> takes only the oldest</span>
          <span className="grow" />
          <div className="seg" role="group" aria-label="View">
            <button type="button" aria-pressed={!list} onClick={() => setView("tiles")}>Tiles</button>
            <button type="button" aria-pressed={list} onClick={() => setView("list")}>List</button>
          </div>
        </div>
      </section>
      <section ref={board} className={`board ${list ? "list" : ""}`} aria-label="Feedback items">
        {(narrow ? NARROW_ORDER : COLUMNS).map((c) => <Col key={c.key} col={c} items={items.filter((i) => columnOf(i) === c.key)} list={list} />)}
      </section>
      <DoneToast />
    </>
  );
}

const STEPS = ["To do", "Claude did it", "Done"];
const EXPLAIN: Record<FeedbackStatus, string> = {
  open: 'Paste the command in Claude Code. Claude moves the item to "Claude did it"; then you check it and mark it done.',
  processed: "Check the change in your app. If it is right, mark it done; if not, reopen it from ⋯ for another pass.",
  done: "You marked this done. Reopen it if the problem comes back.",
  wontfix: "You let this one go. Reopen it to hand it to Claude again.",
};

export function FeedbackScreen({ index, item }: { index: StudioIndex; item: FeedbackItem }) {
  const navigate = useNavigate();
  const fr = item.front;
  const [text, setText] = useState(item.text);
  const [error, setError] = useState("");
  const [source, setSource] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => setText(item.text), [item.text]);

  // An unsaved edit to the text holds every way off the page (links, j / k, Esc, a reload) until the developer agrees.
  const dirty = fr?.status === "open" && text.trim() !== item.text.trim();
  useBlocker({ shouldBlockFn: () => !confirm(`Leave ${item.id} without saving? Your edit to the text is lost.`), disabled: !dirty, enableBeforeUnload: dirty });

  const col = columnOf(item);
  const peers = newestFirst(index.feedback).filter((i) => columnOf(i) === col);
  const at = peers.findIndex((i) => i.id === item.id);
  const prev = peers[at - 1];
  const next = peers[at + 1];
  const go = (i?: FeedbackItem) => i && navigate({ to: "/feedback/$feedbackId", params: { feedbackId: i.id } });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? "") || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      } else if (e.key === "j" && next) go(next);
      else if (e.key === "k" && prev) go(prev);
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

  const act = (f: () => Promise<unknown>) => () => {
    setError("");
    f().catch((e) => setError(reason(e)));
  };
  const status = (s: FeedbackStatus) => act(() => feedbackApi("PATCH", item.id, { status: s }));
  const remove = act(async () => {
    if (!confirm(`Delete ${item.id} and its capture? This cannot be undone.`)) return;
    await feedbackApi("DELETE", item.id);
    navigate({ to: "/feedback" });
  });
  const step = !fr ? -1 : fr.status === "open" ? 0 : fr.status === "processed" ? 1 : 2;
  const colWord = col === "todo" ? "to do" : col === "processed" ? "to check" : "closed";
  // Where to see Claude's change: the page the snap was taken on, else the app (feedback on evidence has no page).
  const where = fr?.url ?? index.app?.url;
  const route = fr?.url && index.app && fr.url.startsWith(index.app.url) ? fr.url.slice(index.app.url.replace(/\/$/, "").length) || "/" : fr?.url;

  return (
    <>
      <h1 className="sr">{item.id}: {item.text.split("\n")[0] || "feedback"}</h1>
      <nav className="fnav" aria-label="Feedback navigation">
        <Link to="/feedback" className="back">← Feedback</Link>
        <span className="grow" />
        <span className="meta">{at + 1} of {peers.length} {colWord}</span>
        <button type="button" className="btn" aria-label="Previous (k)" aria-disabled={!prev} onClick={() => go(prev)}>↑</button>
        <button type="button" className="btn" aria-label="Next (j)" aria-disabled={!next} onClick={() => go(next)}>↓</button>
        <details ref={menu} className="menu" onClick={(e) => e.target instanceof HTMLButtonElement && e.currentTarget.removeAttribute("open")}>
          <summary className="btn ghost" aria-label="More: won't fix, delete, source">⋯</summary>
          <div className="pop">
            {fr?.status === "processed" && <button type="button" onClick={status("open")}>Reopen</button>}
            {fr && (fr.status === "open" || fr.status === "processed") && <button type="button" onClick={status("wontfix")}>Won't fix</button>}
            <button type="button" onClick={() => setSource(!source)}>{source ? "Hide source" : "View source"}</button>
            <button type="button" className="danger" onClick={remove}>Delete</button>
          </div>
        </details>
      </nav>

      {!!item.errors.length && (
        <section className="attention" aria-label="Needs attention">
          <h2>Needs attention <span>.jeyna/feedback/{item.path}</span></h2>
          <ul>{item.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </section>
      )}

      {fr && (
        <section className="item">
          <figure className="stage">
            {fr.capture === "recording" ? <Flipbook frames={fr.frames} alt={item.id} /> : <img src={captureUrl(fr.frames[0].file)} alt={`Capture of ${item.id}`} />}
          </figure>
          <div className="side2">
            <div className="steps3" aria-label={`Status: ${statusWord(fr.status)}`}>
              {STEPS.map((w, n) => (
                <span key={w} style={{ display: "contents" }}>
                  {n > 0 && <span className="bar" />}
                  <span className={n === step ? "on" : ""} aria-current={n === step ? "step" : undefined}>
                    <span className="dot">{n + 1}</span>
                    {n === 2 && fr.status === "wontfix" ? "Won't fix" : w}
                  </span>
                </span>
              ))}
            </div>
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
              <div className="actions">
                {fr.status === "open" && <CopyButton text={prompt(item.id)} label={`Copy ${prompt(item.id)}`} className="primary big" />}
                {fr.status === "processed" && <button type="button" className="btn primary big" onClick={act(() => markDone([item.id]))}>Checked: done</button>}
                {fr.status === "done" && <button type="button" className="btn big" onClick={status("processed")}>Back to Claude did it</button>}
                {(fr.status === "done" || fr.status === "wontfix") && <button type="button" className="btn big" onClick={status("open")}>Reopen</button>}
                {fr.status === "open" && <button type="submit" className="btn big" disabled={!dirty || !text.trim()}>Save text</button>}
              </div>
              {dirty && <p className="meta" role="status">The text has changes you have not saved.</p>}
            </form>
            <p className="meta">{EXPLAIN[fr.status]}</p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </section>
      )}
      {!fr && error && <p className="error" role="alert">{error}</p>}
      {(source || !fr) && <pre className="source">{item.source}</pre>}
      <DoneToast />
    </>
  );
}
