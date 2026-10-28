// Studio · Finding: nav row (back, position, prev / next, Rendered / Source), the head (id, title, chips, Copy path and
// Copy id, Details), then the evidence on the dark stage beside the story (Actual, Expected, Steps, Suggested next step,
// duplicates), or spanning the page with the story below when the shot is wide. j / k / esc. Give feedback on an evidence
// image opens it full size to select a region and write what should change (D36, D37).
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import * as m from "../model.js";
import type { StudioFinding, StudioIndex, StudioRun } from "../types.js";
import { EvidenceLightbox, SavedToast } from "./capture.js";
import { Attention, evidenceUrl, filePath } from "./run.js";
import { Arrow, Card, CopyButton, CopyIcon, Glyph, IdIcon, KindChip, Severity, StatusChip } from "./ui.js";

type Search = m.Filters & { view?: "source" };

const Html = ({ html, className }: { html?: string; className?: string }) => (
  <div className={`prose ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html ?? "" }} />
);

export function FindingScreen({ index, run, finding }: { index: StudioIndex; run: StudioRun; finding: StudioFinding }) {
  const search = useSearch({ strict: false }) as Search;
  const navigate = useNavigate();
  // Fixed when opened, so the item names this finding even if the page behind changes.
  const [lightbox, setLightbox] = useState<{ run: string; evidence: string; finding: string }>();
  const [saved, setSaved] = useState<string>();
  const [natural, setNatural] = useState<number>();
  const { view, ...filters } = search;

  // Position among the rows the run screen shows with the same filters; a folded duplicate steps from its parent.
  const rows = m.filterRows(m.rows(run), run.session, filters);
  const own = rows.findIndex((r) => r.finding.id === finding.id);
  const parent = own < 0 ? rows.findIndex((r) => r.duplicates.some((d) => d.id === finding.id)) : -1;
  const base = own >= 0 ? own : parent;
  const prev = base > 0 ? rows[base - 1] : undefined;
  const next = base >= 0 ? rows[base + 1] : undefined;
  const go = (id: string) => navigate({ to: "/runs/$runId/findings/$findingId", params: { runId: run.id, findingId: id }, search: (s: Search) => s } as never);
  const back = () => navigate({ to: "/runs/$runId", params: { runId: run.id }, search: () => filters } as never);
  const setView = (v?: "source") => navigate({ to: ".", search: (s: Search) => ({ ...s, view: v }), replace: true } as never);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || document.querySelector("dialog[open]")) return;
      if (e.key === "j" && next) go(next.finding.id);
      else if (e.key === "k" && prev) go(prev.finding.id);
      else if (e.key === "Escape") back();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const fr = finding.front;
  const path = filePath(index, run, finding.path);
  const setStatus = `update_status {id: "${finding.id}", run: "${run.id}", status: "fixed"}`;
  const dupRows = fr ? run.findings.filter(m.parsed).filter((d) => d.front.status === "duplicate" && d.front.of === finding.id).sort(m.bySeverity) : [];
  const attention: StudioRun = { ...run, errors: run.errors.filter((e) => e.startsWith(`${finding.path}: `)) };
  // The shot is as wide as the viewport it was taken at ("390x844" → 390), so the layout is known before the image loads;
  // a viewport that does not read falls back to the loaded image. Up to 600 px it sits beside the story, wider spans the page.
  const vw = parseInt(fr?.viewport ?? "", 10);
  const wide = (Number.isNaN(vw) ? (natural ?? 0) : vw) > 600;
  const nextStep = finding.sections["Suggested next step"];

  return (
    <main className="page fpage">
      <nav aria-label="Finding navigation" className="fnav">
        <Link to="/runs/$runId" params={{ runId: run.id }} search={() => filters} className="back">
          <Arrow dir="left" />
          {run.session?.flow ?? "Run"} <span className="mono">{run.id}</span>
        </Link>
        <span className="grow" />
        <span className="pos">{own >= 0 ? `${own + 1} of ${rows.length}` : parent >= 0 ? `duplicate of ${rows[parent].finding.id}` : "outside the current filter"}</span>
        <button type="button" className={`btn ${prev ? "" : "icon"}`} aria-disabled={!prev} aria-label={prev ? `Previous finding ${prev.finding.id} (k)` : "No previous finding"} onClick={() => prev && go(prev.finding.id)}>
          <span aria-hidden="true">↑</span>
          {prev && <span className="mono">{prev.finding.id}</span>}
        </button>
        <button type="button" className={`btn ${next ? "" : "icon"}`} aria-disabled={!next} aria-label={next ? `Next finding ${next.finding.id} (j)` : "No next finding"} onClick={() => next && go(next.finding.id)}>
          {next && <span className="mono">{next.finding.id}</span>}
          <span aria-hidden="true">↓</span>
        </button>
        <div role="group" aria-label="View" className="seg">
          <button type="button" aria-pressed={view !== "source"} onClick={() => setView(undefined)}>Rendered</button>
          <button type="button" aria-pressed={view === "source"} onClick={() => setView("source")}>Source</button>
        </div>
      </nav>

      <section className="fhero">
        <span className="id">{finding.id}</span>
        <h1 className="title">{finding.title ?? finding.id}</h1>
        <div className="row">
          {fr && (
            <>
              <Severity severity={fr.severity} sm={false} />
              <KindChip kind={fr.kind} sm={false} />
              <StatusChip front={fr} runId={run.id} sm={false} />
              <span className="where">
                {fr.scenario} · <span className="mono">{fr.viewport}</span> ·{" "}
                {index.app ? <a className="mono" href={`${index.app.url.replace(/\/+$/, "")}${fr.route}`}>{fr.route}</a> : <span className="mono">{fr.route}</span>}
              </span>
            </>
          )}
          <span className="grow" />
          <CopyButton text={path} label="Copy path" icon={<CopyIcon />} />
          <CopyButton text={finding.id} icon={<IdIcon />} ariaLabel="Copy id" />
        </div>
        {fr && (
          <>
            <p className="meta">Only the status ever changes in a finding file, through <span className="mono">update_status</span>: open → fixed or wontfix after a retest.</p>
            <details className="more">
              <summary>Details</summary>
              <dl className="kv">
                <dt>Case</dt><dd>{fr.case}</dd>
                <dt>Browser</dt><dd>{fr.browser}</dd>
                <dt>Build</dt><dd>{fr.build}</dd>
                {fr.author && <><dt>Author</dt><dd>{fr.author}</dd></>}
                <dt>Created</dt><dd title={fr.created}>{m.dateTime(fr.created)}</dd>
                <dt>Set status</dt>
                <dd className="setstatus"><code>{setStatus}</code><CopyButton text={setStatus} icon={<CopyIcon />} ariaLabel="Copy the update_status call" /></dd>
              </dl>
            </details>
          </>
        )}
      </section>

      <Attention run={attention} />

      {view === "source" || !fr ? (
        <Card className="source" title="Source" sub={<span className="mono">{finding.path} · whole file</span>}>
          <pre>{finding.source}</pre>
        </Card>
      ) : (
        <section className={`split ${wide ? "wide" : ""}`}>
          <div className="stage">
            {fr.evidence.length ? (
              fr.evidence.map((e, i) => (
                <figure key={e}>
                  <a href={evidenceUrl(run.id, e)} target="_blank" rel="noreferrer">
                    <img src={evidenceUrl(run.id, e)} alt={e} onLoad={i === 0 ? (ev) => setNatural(ev.currentTarget.naturalWidth) : undefined} />
                  </a>
                  <figcaption>
                    <span>{e} · {fr.viewport}</span>
                    <button type="button" className="btn" onClick={() => setLightbox({ run: run.id, evidence: e, finding: finding.id })}>Give feedback</button>
                  </figcaption>
                </figure>
              ))
            ) : (
              <p className="none">No evidence.</p>
            )}
          </div>
          <div className="story">
            <div className="actual">
              <h3><span className="glyph fail"><Glyph kind="fail" /></span>Actual</h3>
              <Html html={finding.sections.Actual} />
            </div>
            <div>
              <h3><span className="glyph pass"><Glyph kind="pass" /></span>Expected</h3>
              <Html html={finding.sections.Expected} />
            </div>
            <div>
              <h3>Steps</h3>
              <Html html={finding.sections.Steps} />
            </div>
            <div>
              <h3>Suggested next step</h3>
              <Html html={nextStep} className={/None given\./.test(nextStep ?? "") ? "muted" : ""} />
            </div>
            {!!dupRows.length && (
              <div>
                <h3>Duplicates · {dupRows.length}</h3>
                <div className="duprows">
                  {dupRows.map((d) => (
                    <Link key={d.id} to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: d.id }} search={(s) => s}>
                      <Severity severity={d.front.severity} />
                      <span className="mono">{d.id}</span>
                      <span className="where">{d.front.scenario} · {d.front.viewport}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {lightbox && <EvidenceLightbox {...lightbox} onClose={() => setLightbox(undefined)} onSaved={setSaved} />}
      {saved && <SavedToast id={saved} onDone={() => setSaved(undefined)} />}

      <footer className="foot-keys">
        <span><kbd>j</kbd> <kbd>k</kbd> next, previous</span>
        <span><kbd>esc</kbd> back to the run</span>
      </footer>
    </main>
  );
}
