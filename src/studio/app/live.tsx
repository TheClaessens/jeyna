// Studio · Live (D37, D44): the launcher of the Live window, the app in its own Chrome where the developer snaps and
// records feedback in place. One status row holds every state (checking, app down, closed, opening, open, recording,
// an unsaved draft) with the keys that work in the window under it, then what was captured since it opened.
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";
import { captureUrl, DraftLightbox, SavedToast, windowApi } from "./capture.js";

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const combo = (k: string) => (mac ? `⌥⇧${k}` : `Alt Shift ${k}`);

export function LiveScreen({ index }: { index: StudioIndex }) {
  const app = index.app;
  const w = index.window;
  const [up, setUp] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [saved, setSaved] = useState<string>();

  // Does anything answer at app.url? An opaque response is enough; only a network error means it is down. Asked again,
  // quietly, whenever this tab gets the focus back: the developer likely just started the app (D42).
  const probe = (quiet = false) => {
    if (!app) return;
    if (!quiet) setUp(null);
    fetch(app.url, { mode: "no-cors", cache: "no-store" }).then(() => setUp(true), () => setUp(false));
  };
  useEffect(() => {
    probe();
    const again = () => probe(true);
    addEventListener("focus", again);
    return () => removeEventListener("focus", again);
  }, [app?.url]);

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

  const from = <><span className="mono">app.url</span> in <span className="mono">.jeyna/jeyna.config.yaml</span></>;
  if (!app) {
    return (
      <section className="top">
        <h1 className="h1">Live</h1>
        <p className="down">There is no app to open: {from} is missing or does not parse.</p>
      </section>
    );
  }
  const page = w.url ? (w.url.startsWith(app.url) ? w.url.slice(app.url.replace(/\/$/, "").length) || "/" : w.url) : null;
  const captured = w.openedAt ? index.feedback.filter((i) => i.front?.source === "live" && i.front.created >= w.openedAt!).reverse() : [];
  const down = !w.open && up === false;
  // The row's state words: whether the app answers and whether the window is open (D44).
  const state = w.open
    ? <>{w.recording ? "Recording in the window" : "Window open"}{page && <> on <span className="mono">{page}</span></>}{w.capturing && " · capturing"}</>
    : up === null ? "Checking the app…" : up ? "Answers · window closed" : "Does not answer";

  // A daily page (D44): one sentence, one status row with its actions, the keys on one line. The crab is gone from here.
  return (
    <>
      <section className="top">
        <h1 className="h1">Live</h1>
        <p className="lead">Live opens {app.name} in its own Chrome window: snap or record what should change, and it lands in <Link to="/feedback">Feedback</Link>.</p>
      </section>
      <section className="launch" aria-label="App window">
        <div className="acts">
          <span className="state">
            <span className={`lamp ${w.recording ? "rec" : down ? "down" : !w.open ? "idle" : ""}`} aria-hidden="true" />
            <span className="mono url">{app.url}</span>
            <span className="meta" role="status">{state}</span>
          </span>
          <span className="grow" />
          {w.open ? (
            <>
              {w.recording && <button type="button" className="btn primary" onClick={act("stop")} disabled={busy}>Stop recording</button>}
              <button type="button" className="btn" onClick={act("open")} disabled={busy}>Bring to front</button>
              <button type="button" className="btn" onClick={act("close")} disabled={busy}>Close</button>
            </>
          ) : down ? (
            <>
              <button type="button" className="btn primary" onClick={() => probe()}>Try again</button>
              <button type="button" className="btn" onClick={act("open")} disabled={busy}>Open anyway</button>
            </>
          ) : (
            <button type="button" className="btn primary" onClick={act("open")} disabled={busy || up === null}>{busy ? "Opening…" : "Open app window"}</button>
          )}
        </div>
        {down && <p className="down">Nothing answers at <span className="mono">{app.url}</span>, set as {from}. Start your app, then try again.</p>}
        {w.draft && (
          <div className="draft">
            <span>
              The app window closed with unsaved feedback: {w.draft.capture === "snap" ? "a snap" : `a recording of ${w.draft.frames} frames`}
              {w.draft.text.trim() && <>, "<b>{w.draft.text.trim().split("\n")[0]}</b>"</>}.
            </span>
            <div className="acts">
              <button type="button" className="btn primary" onClick={() => setFinishing(true)}>Finish it here</button>
              <button type="button" className="btn" onClick={act("discard-draft")} disabled={busy}>Discard</button>
            </div>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {/* The rest of the keys (select all, move, cancel) are in the help sheet. */}
        <p className="keyline">
          <span>In the window:</span>
          <span><kbd>{combo("S")}</kbd> snap</span>
          <span><kbd>{combo("R")}</kbd> record, again to stop</span>
          <span><kbd>{mac ? "⌘↩" : "Ctrl ↩"}</kbd> save</span>
        </p>
      </section>
      {finishing && w.draft && <DraftLightbox draft={w.draft} onClose={() => setFinishing(false)} onSaved={setSaved} />}
      {saved && <SavedToast id={saved} onDone={() => setSaved(undefined)} />}

      {!!captured.length && (
        <section aria-labelledby="captured-h">
          <h2 className="h2" id="captured-h"><span className="px">{captured.length}</span>captured in this window</h2>
          <div className="rows">
            {captured.map((i) => (
              <div key={i.id} className="fb row">
                <Link to="/feedback/$feedbackId" params={{ feedbackId: i.id }}>
                  <span className="shot"><img src={captureUrl(i.front!.frames[0].file)} alt="" /></span>
                  <span className="body">
                    <span className="t">{i.text.split("\n")[0]}</span>
                    <span className="m"><span className="mono">{i.id}</span><span>{i.front!.url ?? "Live"}</span><span>{m.hm(i.front!.created)}</span></span>
                  </span>
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="meta">The window keeps its own Chrome profile in <span className="mono">.jeyna/chrome-profile/</span>, so your logins stay.</p>
    </>
  );
}
