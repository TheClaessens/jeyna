// Studio · Live (D37): the launcher of the Live window, the app in its own Chrome where the developer snaps and records
// feedback in place. Open or bring it to the front, stop a recording, close it, the keys that work in it, and what was
// captured since it opened.
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { StudioIndex } from "../types.js";
import { DraftLightbox, SavedToast, windowApi } from "./capture.js";
import { FeedbackRow, key, mac } from "./feedback.js";
import { Plate } from "./ui.js";

export function LiveScreen({ index }: { index: StudioIndex }) {
  const app = index.app;
  const w = index.window;
  const [up, setUp] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [saved, setSaved] = useState<string>();

  // Does anything answer at app.url? An opaque response is enough; only a network error means it is down.
  const probe = () => {
    if (!app) return;
    setUp(null);
    fetch(app.url, { mode: "no-cors", cache: "no-store" }).then(() => setUp(true), () => setUp(false));
  };
  useEffect(probe, [app?.url]);

  const act = (action: "open" | "close" | "stop" | "discard-draft") => async () => {
    setBusy(true);
    setError("");
    try {
      await windowApi({ action });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!app) return <p className="empty-state">No app.url: .jeyna/jeyna.config.yaml is missing or does not parse.</p>;
  const page = w.url ? (w.url.startsWith(app.url) ? w.url.slice(app.url.replace(/\/$/, "").length) || "/" : w.url) : null;
  const captured = w.openedAt ? index.feedback.filter((i) => i.front?.source === "live" && i.front.created >= w.openedAt!).reverse() : [];

  return (
    <main className="page live">
      {w.draft && (
        <section className="attention draft">
          <p>
            The app window closed with unsaved feedback: {w.draft.capture === "snap" ? "a snap" : `a recording of ${w.draft.frames} frames`}
            {w.draft.text.trim() && <>, “<b>{w.draft.text.trim().split("\n")[0]}</b>”</>}.
          </p>
          <span className="grow" />
          <button type="button" className="btn primary" onClick={() => setFinishing(true)}>Finish it here</button>
          <button type="button" className="btn" onClick={act("discard-draft")} disabled={busy}>Discard</button>
        </section>
      )}
      {finishing && w.draft && <DraftLightbox draft={w.draft} onClose={() => setFinishing(false)} onSaved={setSaved} />}
      {saved && <SavedToast id={saved} onDone={() => setSaved(undefined)} />}

      {w.open ? (
        <section className={`winstate ${w.recording ? "rec" : "on"}`}>
          <h1 className="display">
            <span className="dot" aria-hidden="true" />
            {w.recording ? "Recording" : "App window open"}
          </h1>
          <p className="lead">
            {page ? <span className="mono">{page}</span> : app.name}
            {w.capturing && <span className="meta"> · capturing</span>}
          </p>
          <div className="actions">
            {w.recording && <button type="button" className="btn primary big" onClick={act("stop")} disabled={busy}>Stop recording</button>}
            <button type="button" className={`btn ${w.recording ? "" : "primary"}`} onClick={act("open")} disabled={busy}>Bring to front</button>
            <button type="button" className="btn" onClick={act("close")} disabled={busy}>Close</button>
          </div>
        </section>
      ) : up === false ? (
        <Plate
          h1
          title="Live"
          actions={
            <>
              <button type="button" className="btn primary big" onClick={probe}>Try again</button>
              <button type="button" className="btn" onClick={act("open")} disabled={busy}>Open anyway</button>
            </>
          }
        >
          <p>Nothing answers at <code>{app.url}</code>. Start your app, then try again.</p>
        </Plate>
      ) : (
        <Plate
          h1
          title="Live"
          actions={
            <>
              <button type="button" className="btn primary big" onClick={act("open")} disabled={busy || up === null}>{busy ? "Opening…" : "Open app window"}</button>
              <code>{app.url}</code>
            </>
          }
        >
          <p>Use {app.name} in its own Chrome window. Snap or record right where you see something; it lands in <Link to="/feedback">Feedback</Link>.</p>
        </Plate>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <section className="sect">
        <header><h2>In the app window</h2><span className="meta">or use Jeyna's pill, bottom right</span></header>
        <div className="keys">
          <div className="key"><kbd>{key("S")}</kbd><b>Snap</b><span>Freeze, select, write what should change</span></div>
          <div className="key"><kbd>{key("R")}</kbd><b>Record</b><span>A frame every half second, up to 20 s</span></div>
          <div className="key"><kbd>A</kbd><b>Whole window</b><span>Select all of it</span></div>
          <div className="key"><kbd>{mac ? "⌘↩" : "Ctrl+↩"}</kbd><b>Save</b><span>Lands in Feedback</span></div>
          <div className="key"><kbd>Esc</kbd><b>Cancel</b><span>Asks first if you wrote something</span></div>
        </div>
      </section>

      {!!captured.length && (
        <section className="sect">
          <header><h2>Captured in this window</h2></header>
          <div className="card">{captured.map((i) => <FeedbackRow key={i.id} item={i} />)}</div>
        </section>
      )}

      <p className="meta">Chrome with this project's own profile in <span className="mono">.jeyna/chrome-profile/</span>, so logins stay between sessions.</p>
    </main>
  );
}
