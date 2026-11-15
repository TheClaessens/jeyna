// Jeyna studio UI: TanStack Router (the routing half of TanStack Start) over the sidecar's SSE index. Playtests (run,
// finding), Feedback (board, item) and Live, beside one sidebar.
import { createRootRoute, createRoute, createRouter, Navigate, Outlet, RouterProvider, useLocation, useParams } from "@tanstack/react-router";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as m from "../model.js";
import { pageTitle, yourTurn } from "./derive.js";
import { DoneToast, FeedbackListScreen, FeedbackScreen } from "./feedback.js";
import { FindingScreen } from "./finding.js";
import { LiveScreen } from "./live.js";
import { RunScreen } from "./run.js";
import { useStudio } from "./store.js";
import { HelpSheet, pageKey, type Section, Sidebar, useLetters, Vacant } from "./ui.js";
import "../overlay/overlay.css";
import "./studio.css";

// Search params are plain strings (?view=list), not JSON. Params whose control is gone (the old run filters, ?show=)
// are dropped by each route's validateSearch, so old links still load.
const parseSearch = (str: string) => Object.fromEntries(new URLSearchParams(str));
const stringifySearch = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

// The page's heading, or the page itself, gets the focus (D42), so a screen reader hears where it landed. Not when the
// page put the focus inside itself already (a link kept across the change, a card it restored), so the page's own
// keyboard work is never undone. A finding and a feedback item keep their bar above the heading: Tab from the heading
// goes to the bar's first control (D44, firstTab below), Shift+Tab reaches its last one by itself.
function focusPage(main: HTMLElement) {
  const at = document.activeElement;
  if (at && at !== document.body && main.contains(at)) return false;
  const h1 = main.querySelector<HTMLElement>("h1") ?? main;
  if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
  h1.focus({ preventScroll: true });
  return true;
}

// Tab on a page heading that comes after the page's bar: the bar's first action (Copy for Claude, Mark done…), else its
// first control, not the screenshot after the heading. From there Tab and Shift+Tab walk the bar as it reads.
function firstTab(e: KeyboardEvent, main: HTMLElement) {
  const h1 = document.activeElement;
  if (e.key !== "Tab" || e.shiftKey || !(h1 instanceof HTMLHeadingElement) || h1.tagName !== "H1" || !main.contains(h1)) return;
  const bar = main.querySelector(".fbar");
  if (!bar || !(bar.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
  const control = "a[href], button:not([disabled]), summary";
  const first = bar.querySelector<HTMLElement>(`.acts :is(${control})`) ?? bar.querySelector<HTMLElement>(control);
  if (!first) return;
  e.preventDefault();
  first.focus();
}

function Root() {
  const { index, connected } = useStudio();
  const { runId } = useParams({ strict: false }) as { runId?: string };
  const path = useLocation({ select: (l) => l.pathname });
  const section: Section = path.startsWith("/live") ? "live" : path.startsWith("/feedback") ? "feedback" : "playtests";
  const main = useRef<HTMLElement>(null);
  const [help, setHelp] = useState(false);
  const [said, setSaid] = useState("");
  const title = pageTitle(path, index);
  const letters = useLetters();

  useEffect(() => {
    document.title = title;
  }, [title]);
  // On every route change but the first load (and its redirect from /): focus the page, or say where we are when the
  // focus stays put.
  const prev = useRef(path);
  useEffect(() => {
    const from = prev.current;
    prev.current = path;
    if (from === path || from === "/") return;
    const frame = requestAnimationFrame(() => main.current && !focusPage(main.current) && setSaid(document.title));
    return () => cancelAnimationFrame(frame);
  }, [path]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (main.current) firstTab(e, main.current);
      if (e.key !== "?" || !pageKey(e)) return;
      e.preventDefault();
      setHelp(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const skip = (e: MouseEvent) => {
    e.preventDefault();
    if (main.current) focusPage(main.current) || main.current.focus();
  };
  return (
    // Single-key shortcuts off: the key hints beside the buttons hide with them (D44).
    <div className="app" data-letters={letters ? undefined : "off"}>
      <a href="#main" className="skip" onClick={skip}>Skip to content</a>
      <Sidebar index={index} connected={connected} section={section} runId={runId} yours={index ? yourTurn(index.feedback) : 0} onHelp={() => setHelp(true)} />
      <main className="main" id="main" ref={main} tabIndex={-1}>
        {index && !connected && (
          <p className="stale" role="status">
            The studio sidecar stopped answering. This page shows the files as they were at {m.hm(index.generated)} and may be out of date.
            The page keeps trying to reconnect. If it does not come back, run <span className="mono">/jeyna:studio</span> again.
          </p>
        )}
        {index ? <Outlet /> : <p className="meta">{connected ? "Reading .jeyna/…" : "Connecting to the studio sidecar…"}</p>}
        {/* Here, not on a page, so it outlives the move to the next item without taking the focus twice (D43). */}
        <DoneToast />
      </main>
      <span className="sr" role="status">{said}</span>
      {help && <HelpSheet onClose={() => setHelp(false)} />}
    </div>
  );
}

function Home() {
  const { index } = useStudio();
  if (!index) return null;
  if (!index.runs.length) {
    return (
      <Vacant title="No runs yet">
        <span>Start one with <span className="mono">/jeyna:playtest</span>; it appears here as it is written.</span>
      </Vacant>
    );
  }
  return <Navigate to="/runs/$runId" params={{ runId: index.runs[0].id }} replace />;
}

function RunPage() {
  const { index } = useStudio();
  const { runId } = runRoute.useParams();
  const run = index?.runs.find((r) => r.id === runId);
  if (!index) return null;
  if (!run) return <Vacant title="No such run">No run {runId} under .jeyna/playtests/.</Vacant>;
  return <RunScreen key={run.id} index={index} run={run} />;
}

function FindingPage() {
  const { index } = useStudio();
  const { runId, findingId } = findingRoute.useParams();
  const run = index?.runs.find((r) => r.id === runId);
  const finding = run?.findings.find((f) => f.id === findingId);
  if (!index) return null;
  if (!run || !finding) return <Vacant title="No such finding">No finding {findingId} in run {runId}.</Vacant>;
  return <FindingScreen index={index} run={run} finding={finding} />;
}

function LivePage() {
  const { index } = useStudio();
  return index && <LiveScreen index={index} />;
}

function FeedbackListPage() {
  const { index } = useStudio();
  return index && <FeedbackListScreen index={index} />;
}

function FeedbackPage() {
  const { index } = useStudio();
  const { feedbackId } = feedbackRoute.useParams();
  const item = index?.feedback.find((i) => i.id === feedbackId);
  if (!index) return null;
  if (!item) return <Vacant title="No such feedback">No feedback {feedbackId} under .jeyna/feedback/.</Vacant>;
  return <FeedbackScreen key={item.id} index={index} item={item} />;
}

const rootRoute = createRootRoute({ component: Root, notFoundComponent: () => <Vacant title="Nothing here" /> });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });
const runRoute = createRoute({ getParentRoute: () => rootRoute, path: "/runs/$runId", validateSearch: () => ({}), component: RunPage });
const findingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/runs/$runId/findings/$findingId",
  validateSearch: (s: Record<string, unknown>): { view?: "source" } => (s.view === "source" ? { view: "source" } : {}),
  component: FindingPage,
});
const liveRoute = createRoute({ getParentRoute: () => rootRoute, path: "/live", component: LivePage });
const feedbackListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/feedback",
  // No view: List under 900 px, beside a terminal; Tiles above (D42).
  validateSearch: (s: Record<string, unknown>): { view?: "list" | "tiles" } => (s.view === "list" || s.view === "tiles" ? { view: s.view } : {}),
  component: FeedbackListPage,
});
const feedbackRoute = createRoute({ getParentRoute: () => rootRoute, path: "/feedback/$feedbackId", component: FeedbackPage });
const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute, runRoute, findingRoute, liveRoute, feedbackListRoute, feedbackRoute]), parseSearch, stringifySearch });
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
