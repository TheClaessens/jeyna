// What the shell says about the index: the tab title of a page and the Feedback badge (D42).
import type { FeedbackItem } from "../../feedback.js";
import * as m from "../model.js";
import type { StudioIndex } from "../types.js";

// The developer's turn: processed items wait on their check, broken items on a fix by hand. Open items are Claude's.
export const yourTurn = (items: FeedbackItem[]) => items.filter((i) => !i.front || i.front.status === "processed").length;

// The tab title: the page first, then the project, so a row of tabs reads at a glance.
export function pageTitle(path: string, index: StudioIndex | null): string {
  const project = index?.app?.name ?? "Jeyna studio";
  if (!index) return project;
  const [, a, id, b, sub] = path.split("/").map(decodeURIComponent);
  let page = "Jeyna studio";
  if (a === "runs" && id) {
    const run = index.runs.find((r) => r.id === id);
    if (b === "findings" && sub) {
      const f = run?.findings.find((x) => x.id === sub);
      page = f ? (f.title ? `${f.id} ${f.title}` : f.id) : "No such finding";
    } else if (!run) page = "No such run";
    else page = run.session ? `${m.outcome(run.session).text} · ${m.flowName(run.session)}` : run.id;
  } else if (a === "feedback") {
    const item = id ? index.feedback.find((i) => i.id === id) : undefined;
    page = !id ? "Feedback" : item ? `${item.id} ${item.text.split("\n")[0]}`.trim() : "No such feedback";
  } else if (a === "live") page = "Live";
  return page === project ? page : `${page} · ${project}`;
}
