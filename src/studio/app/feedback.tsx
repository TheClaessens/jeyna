// Studio · Feedback (D36): every item with its status and the prompt to hand Claude, and one item's page, where the
// developer edits the text while it is open, sets its status (done is theirs to give) or deletes it.
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { FeedbackFront, FeedbackItem, FeedbackStatus } from "../../feedback.js";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";
import { captureUrl, feedbackApi, Flipbook, prompt } from "./capture.js";
import { evidenceUrl } from "./run.js";
import { Arrow, Card, CopyButton, CopyIcon, Glyph, Plate, VerdictChip } from "./ui.js";

export const FEEDBACK_VIEWS = ["todo", "open", "processed", "done", "wontfix", "all"] as const;
export type FeedbackView = (typeof FEEDBACK_VIEWS)[number];
const VIEW_LABEL: Record<FeedbackView, string> = { todo: "To do", open: "Open", processed: "Processed", done: "Done", wontfix: "Won't fix", all: "All" };
// Offered as the segmented control; open and wontfix stay reachable (and in the URL) behind "More".
const MAIN_VIEWS: FeedbackView[] = ["todo", "processed", "done", "all"];
const MORE_VIEWS: FeedbackView[] = ["open", "wontfix"];
// To do is what still needs someone: open for Claude, processed for the developer's check. A broken item always shows.
const inView = (i: FeedbackItem, v: FeedbackView) =>
  !i.front || v === "all" || (v === "todo" ? i.front.status === "open" || i.front.status === "processed" : i.front.status === v);
export const todo = (items: FeedbackItem[]) => items.filter((i) => inView(i, "todo")).length;

// The Live window's keys: ⌥⇧ on a Mac, Alt+Shift elsewhere.
export const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const key = (k: string) => (mac ? `⌥⇧${k}` : `Alt+Shift+${k}`);

const title = (i: FeedbackItem) => i.text.split("\n")[0] || i.id;
const captureWords = (fr: FeedbackFront) => (fr.capture === "recording" ? `▶ recording, ${fr.frames.length} frames` : "snap");

export function FeedbackStatusChip({ status, sm = true }: { status: FeedbackStatus; sm?: boolean }) {
  if (status === "open") return <span className={`chip open ${sm ? "sm" : ""}`}>open</span>;
  if (status === "processed") return <VerdictChip kind="blocked" label="processed · check it" sm={sm} />;
  return <VerdictChip kind={status === "done" ? "pass" : "wontfix"} label={status === "done" ? "done" : "won't fix"} sm={sm} />;
}

// Where it was captured: Live, or the finding (or run) and the evidence file it was drawn on.
function Where({ front }: { front: FeedbackFront }) {
  if (front.source === "live") return <>Live</>;
  return (
    <span className="mono">
      {front.finding ? (
        <Link to="/runs/$runId/findings/$findingId" params={{ runId: front.run!, findingId: front.finding }}>{front.finding}</Link>
      ) : (
        <Link to="/runs/$runId" params={{ runId: front.run! }}>{front.run}</Link>
      )}{" "}
      · <a href={evidenceUrl(front.run!, front.evidence!)} target="_blank" rel="noreferrer">{front.evidence}</a>
    </span>
  );
}

// One row: capture thumbnail, title (the link, stretched over the row), meta line, status; a processed item also gets
// its "Checked: done" right here, a real button outside the link.
export function FeedbackRow({ item, onError }: { item: FeedbackItem; onError?: (message: string) => void }) {
  const fr = item.front;
  const done = () => feedbackApi("PATCH", item.id, { status: "done" }).catch((e) => onError?.((e as Error).message));
  return (
    <div className="fbrow">
      <span className="shot">{fr ? <img src={captureUrl(fr.frames[0].file)} alt="" /> : <span className="blocked"><Glyph kind="blocked" size={24} /></span>}</span>
      <span className="body">
        <Link to="/feedback/$feedbackId" params={{ feedbackId: item.id }} className="t">{title(item)}</Link>
        <span className="meta">
          <span className="mono">{item.id}</span> ·{" "}
          {fr ? (
            <>{captureWords(fr)} · <Where front={fr} /> · {m.dateTime(fr.created)}</>
          ) : (
            <span className="error">does not parse: {item.errors[0]}</span>
          )}
        </span>
      </span>
      {fr && (
        <span className="side">
          <FeedbackStatusChip status={fr.status} />
          {fr.status === "processed" && onError && <button type="button" className="btn sm" onClick={done}>Checked: done</button>}
        </span>
      )}
    </div>
  );
}

export function FeedbackListScreen({ index }: { index: StudioIndex }) {
  const { show: view = "todo" } = useSearch({ strict: false }) as { show?: FeedbackView };
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const items = [...index.feedback].reverse().filter((i) => inView(i, view)); // newest first
  const count = (v: FeedbackView) => index.feedback.filter((i) => i.front && inView(i, v)).length;
  const go = (v: FeedbackView) => navigate({ to: "/feedback", search: v === "todo" ? {} : { show: v }, replace: true } as never);
  return (
    <main className="page fb">
      <section className="fbhero">
        <h1 className="display">Feedback</h1>
        <p className="lead">Snap or record on <Link to="/live">Live</Link> or on a finding's evidence, then hand it to Claude.</p>
        <div className="promptrow">
          <code className="pill">{prompt()}</code>
          <CopyButton text={prompt()} label="Copy prompt" className="primary big" />
          <span className="meta">lists what is to do · <span className="mono">/jeyna:feedback-next</span> takes the oldest open item</span>
        </div>
      </section>

      <div className="views">
        <div role="group" aria-label="Status" className="seg">
          {MAIN_VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={v === view} onClick={() => go(v)}>
              {VIEW_LABEL[v]} <span className="n">{count(v)}</span>
            </button>
          ))}
        </div>
        <details className="more" open={MORE_VIEWS.includes(view)}>
          <summary>More</summary>
          <div role="group" aria-label="More statuses" className="seg">
            {MORE_VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={v === view} onClick={() => go(v)}>
                {VIEW_LABEL[v]} <span className="n">{count(v)}</span>
              </button>
            ))}
          </div>
        </details>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {items.length ? (
        <section className="card">
          {items.map((i) => <FeedbackRow key={i.id} item={i} onError={setError} />)}
        </section>
      ) : !index.feedback.length ? (
        <Plate title="No feedback yet.">
          <p>Open <Link to="/live">Live</Link> and press <code>{key("S")}</code>.</p>
        </Plate>
      ) : view === "todo" ? (
        <Plate title="All quiet on deck.">
          <p>Nothing needs you.</p>
        </Plate>
      ) : (
        <p className="meta">Nothing here with this status.</p>
      )}
    </main>
  );
}

export function FeedbackScreen({ index, item }: { index: StudioIndex; item: FeedbackItem }) {
  const navigate = useNavigate();
  const fr = item.front;
  const [text, setText] = useState(item.text);
  const [error, setError] = useState("");
  const [source, setSource] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => setText(item.text), [item.text]);

  const act = (f: () => Promise<unknown>) => () => {
    setError("");
    if (menu.current) menu.current.open = false;
    f().catch((e) => setError((e as Error).message));
  };
  const status = (s: FeedbackStatus) => act(() => feedbackApi("PATCH", item.id, { status: s }));
  const remove = act(async () => {
    if (!confirm(`Delete ${item.id} and its capture? This cannot be undone.`)) return;
    await feedbackApi("DELETE", item.id);
    navigate({ to: "/feedback" } as never);
  });
  const st = fr?.status;

  return (
    <main className="page fb">
      <nav aria-label="Feedback navigation" className="fbnav">
        <Link to="/feedback" className="back"><Arrow dir="left" />Feedback</Link>
        <span className="grow" />
        <button type="button" className="btn ghost" aria-pressed={source} onClick={() => setSource(!source)}>Source</button>
        <details className="menu" ref={menu} onKeyDown={(e) => e.key === "Escape" && (e.currentTarget.open = false)}>
          <summary className="btn icon" aria-label="More: reopen, won't fix, delete">⋯</summary>
          <div className="pop">
            {fr && st !== "open" && <button type="button" onClick={status("open")}>Reopen</button>}
            {fr && st !== "wontfix" && st !== "done" && <button type="button" onClick={status("wontfix")}>Won't fix</button>}
            <button type="button" className="danger" onClick={remove}>Delete…</button>
          </div>
        </details>
      </nav>

      {!!item.errors.length && (
        <Card className="attention" pad={false} title={<><Glyph kind="blocked" size={16} />Needs attention</>} sub={`.jeyna/feedback/${item.path}`}>
          <div className="row"><ul>{item.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>
        </Card>
      )}

      <section className={fr ? "fbsplit" : "fbstory"}>
        {fr && (
          <figure className="stage">
            {fr.capture === "recording" ? <Flipbook frames={fr.frames} /> : <img src={captureUrl(fr.frames[0].file)} alt={`Capture of ${item.id}`} />}
            <figcaption className="mono">
              {captureWords(fr)}{fr.viewport && ` · ${fr.viewport.width} × ${fr.viewport.height}`}
              {fr.source === "evidence" && <> · <a href={evidenceUrl(fr.run!, fr.evidence!)} target="_blank" rel="noreferrer">full evidence image</a></>}
            </figcaption>
          </figure>
        )}
        <div className="fbstory">
          <span className="mono meta">{item.id}</span>
          <h1 className="title">{title(item)}</h1>
          {fr && (
            <>
              <span><FeedbackStatusChip status={fr.status} sm={false} /></span>
              <p className="meta">
                from <Where front={fr} />{fr.url && <> · <span className="mono">{fr.url}</span></>} · <span title={fr.created}>{m.dateTime(fr.created)}</span>
              </p>
              {fr.note && <p className="note"><span className="meta">Note</span> {fr.note}</p>}
            </>
          )}

          {source ? (
            <div className="fbsrc">
              <span className="mono meta">{index.root}/.jeyna/feedback/{item.path}</span>
              <pre>{item.source}</pre>
            </div>
          ) : st === "open" ? (
            <form className="fbtext" onSubmit={(e) => (e.preventDefault(), act(() => feedbackApi("PATCH", item.id, { text }))())}>
              <label>
                What should change
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} />
              </label>
              <div className="actions">
                <CopyButton text={prompt(item.id)} label={`Copy ${prompt(item.id)}`} icon={<CopyIcon />} className="primary" />
                <button type="submit" className="btn" disabled={text.trim() === item.text || !text.trim()}>Save text</button>
                {text !== item.text && <button type="button" className="btn ghost" onClick={() => setText(item.text)}>Discard changes</button>}
              </div>
              <p className="meta">Paste it in Claude Code; Claude marks it processed, you check it and mark it done.</p>
            </form>
          ) : (
            <>
              <p className="fbbody">{item.text}</p>
              <div className="actions">
                {st === "processed" && (
                  <>
                    <button type="button" className="btn primary" onClick={status("done")}>Checked: done</button>
                    <CopyButton text={prompt(item.id)} label="Copy prompt" icon={<CopyIcon />} />
                  </>
                )}
                {(st === "done" || st === "wontfix") && <button type="button" className="btn primary" onClick={status("open")}>Reopen</button>}
              </div>
              {fr && <p className="meta">Reopen to edit the text.</p>}
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </section>
    </main>
  );
}
