// Studio · Run ("chart room"): the runs rail, then one column: the hero (the score is the H1, the verdict bar beside it
// filters by verdict), needs attention when there is something, one line on what changed since the last run, the
// findings (evidence-first rows, duplicates folded under the finding they repeat) and the scenario × viewport matrix.
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { Session } from "../../schema.js";
import * as m from "../model.js";
import type { StudioIndex, StudioRun } from "../types.js";
import { useNow } from "./store.js";
import { Card, CopyButton, CopyIcon, Diamond, Glyph, type GlyphKind, Plate, Severity, StatusChip, Switch, VerdictChip } from "./ui.js";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const evidenceUrl = (runId: string, file: string) => `/runs/${encodeURIComponent(runId)}/evidence/${encodeURIComponent(file)}`;
export const filePath = (index: StudioIndex, run: StudioRun, path: string) => `${index.root}/.jeyna/playtests/${run.id}/${path}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Rail({ index, current }: { index: StudioIndex; current?: string }) {
  return (
    <nav aria-label="Runs" className="rail">
      <h2>Runs</h2>
      {index.runs.map((r) => {
        const s = r.session;
        const o = s && m.outcome(s);
        return (
          <Link key={r.id} to="/runs/$runId" params={{ runId: r.id }} className="run" aria-current={r.id === current ? "page" : undefined}>
            <span className={`g ${o?.glyph ?? "blocked"}`}><Glyph kind={o?.glyph ?? "blocked"} /></span>
            <span className="id">{r.id}</span>
            <small>{s && o ? `${m.flowName(s)} · ${o.text}` : r.sessionError ? "session.json does not read" : "no session.json"}</small>
          </Link>
        );
      })}
      {!index.runs.length && <small className="meta">No runs yet.</small>}
    </nav>
  );
}

// Validation lines grouped by file, each a link when it is a finding file. Shown only when there is something.
export function Attention({ run }: { run: StudioRun }) {
  if (!run.errors.length) return null;
  const groups = new Map<string, string[]>();
  for (const line of run.errors) {
    const i = line.indexOf(": ");
    const [path, msg] = i < 0 ? [line, ""] : [line.slice(0, i), line.slice(i + 2)];
    groups.set(path, [...(groups.get(path) ?? []), msg]);
  }
  return (
    <Card className="attention" pad={false} title={<><Glyph kind="blocked" size={16} />Needs attention</>} sub={`${m.plural(groups.size, "file")} · the studio shows every file as it is and edits none`}>
      {[...groups].map(([path, msgs]) => {
        const fid = /^findings\/(.+)\.md$/.exec(path)?.[1];
        return (
          <div key={path} className="row">
            <span className="path">
              {fid ? (
                <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: fid }} search={(s) => s}>
                  {path}
                </Link>
              ) : (
                path
              )}
            </span>
            <ul>{msgs.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        );
      })}
    </Card>
  );
}

type Set = (patch: Partial<m.Filters>) => void;
const said = (k: string) => (k === "none" ? "no verdict" : k === "pass" ? "passed" : k === "fail" ? "failed" : k);

// The stacked verdict bar: one segment per verdict with cases, each legend entry a button for the `verdict` filter.
// Cases without a verdict yet get a segment and a plain legend entry: there is no filter for them.
function Counts({ session, f, set }: { session: Session; f: m.Filters; set: Set }) {
  const n = (r: string) => session.verdicts.filter((v) => v.result === r).length;
  const parts = [...m.RESULTS.map((r) => [r, n(r)] as const), ["none", session.cases.length - session.verdicts.length] as const].filter(([, c]) => c > 0);
  if (!parts.length) return null;
  return (
    <div className="vbar">
      <div className="bar" role="img" aria-label={parts.map(([k, c]) => `${c} ${said(k)}`).join(", ")}>
        {parts.map(([k, c]) => <span key={k} className={k} style={{ flex: c }} />)}
      </div>
      <div className="legend">
        {parts.map(([k, c]) =>
          k === "none" ? (
            <span key={k} className="none"><i className="sq" />No verdict <b>{c}</b></span>
          ) : (
            <button key={k} type="button" className={k} aria-pressed={f.verdict === k} onClick={() => set({ verdict: f.verdict === k ? undefined : k })}>
              <i className="sq" />{cap(k)} <b>{c}</b>
            </button>
          ),
        )}
      </div>
    </div>
  );
}

function Head({ index, run, f, set }: { index: StudioIndex; run: StudioRun; f: m.Filters; set: Set }) {
  const s = run.session;
  const now = useNow();
  if (!s) {
    return (
      <section className="hero">
        <div className="eyebrow"><span className="mono">{run.id}</span></div>
        <h1 className="display">{run.sessionError ? "session.json does not read" : "No session.json"}</h1>
        {run.sessionError && <p className="error mono">{run.sessionError}</p>}
      </section>
    );
  }
  const o = m.outcome(s);
  const files = run.findings.length;
  const broken = run.findings.filter((x) => !x.front).length;
  const batches = new Set(s.testers.map((t) => t.batch)).size || 1;
  return (
    <section className="hero">
      <div className="eyebrow">
        {s.status === "running" && <Diamond live />}
        <b>{m.flowName(s)}</b>
        <span className="mono">{s.id}</span>
        <span title={s.started}>{when(s.started)} · {m.duration(s.started, s.finished ?? now)}</span>
        <span>{s.mode}{m.isRetest(s) ? " · retest" : ""}</span>
      </div>
      <div className="scoreline">
        <h1 className="score">
          <span className={`big ${o.verb}`}>{o.count}</span>
          <span className="of">
            of {m.plural(o.of, "case")}<br />{o.verb}
            {s.status === "running" && o.failing > 0 && <span className="failing"> · {o.failing} failing</span>}
          </span>
        </h1>
        {s.status === "aborted" && <VerdictChip kind="aborted" label={o.text} />}
        <Counts session={s} f={f} set={set} />
      </div>
      {s.summary && <p className="lead">{s.summary}</p>}
      <details className="more">
        <summary>Run details</summary>
        <dl className="kv">
          <dt>Build</dt><dd>{s.build}</dd>
          <dt>Time</dt><dd title={`${s.started}${s.finished ? ` → ${s.finished}` : ""}`}>{m.clock(s.started)} → {s.finished ? m.clock(s.finished) : "…"}</dd>
          <dt>Testers</dt><dd>{s.testers.length} in {m.plural(batches, "batch", "batches")}</dd>
          {index.app && (<><dt>App</dt><dd><a href={index.app.url}>{index.app.url}</a></dd></>)}
          <dt>Files</dt><dd>{m.plural(files, "finding file")}, {broken ? `${broken} ${broken === 1 ? "does" : "do"} not parse` : "all parse"}</dd>
        </dl>
      </details>
    </section>
  );
}

// What changed since the last done run of the flow: every change, regressions (was pass, now not) first; three shown.
function Since({ run }: { run: StudioRun }) {
  const d = run.since;
  if (!d) return null;
  const prev = <Link to="/runs/$runId" params={{ runId: d.run }} className="mono">{d.run}</Link>;
  if (!d.changed.length) return <p className="since same">Same verdicts as {prev}.</p>;
  const regressed = (c: (typeof d.changed)[number]) => c.was === "pass" && c.now !== "pass";
  const all = [...d.changed.filter(regressed), ...d.changed.filter((c) => !regressed(c))];
  const change = (c: (typeof all)[number], i: number) => (
    <li key={i}>
      <b>{c.scenario}</b>
      <span className="mono meta">{c.viewport}</span>
      <VerdictChip kind={c.was as GlyphKind} sm />
      <span className="meta" aria-label="now">→</span>
      <VerdictChip kind={c.now as GlyphKind} sm />
    </li>
  );
  return (
    <section className="since" aria-label="Since last run">
      <p>
        <span className={`chip sm ${all.some(regressed) ? "fail" : "pass"}`}>● {d.changed.length} changed</span>
        <span>since {prev}:</span>
      </p>
      <ul>{all.slice(0, 3).map(change)}</ul>
      {all.length > 3 && (
        <details className="more">
          <summary>{all.length - 3} more</summary>
          <ul>{all.slice(3).map((c, i) => change(c, i + 3))}</ul>
        </details>
      )}
    </section>
  );
}

function Findings({ index, run, f, set }: { index: StudioIndex; run: StudioRun; f: m.Filters; set: Set }) {
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || t?.tagName === "INPUT" || t?.tagName === "TEXTAREA") return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const all = m.rows(run);
  const visible = m.filterRows(all, run.session, f);
  const c = m.counts(run);
  const dups = m.showDuplicates(f);
  const countBy = (pick: (r: m.Row) => string) => (v: string) => all.filter((r) => pick(r) === v).length;
  const scenarios = run.session?.scenarios.map((s) => s.name) ?? [...new Set(all.map((r) => r.finding.front.scenario))];
  const viewports = [...new Set((run.session?.cases ?? []).map((x) => x.viewport).concat(all.map((r) => r.finding.front.viewport)))];
  const facets: [keyof m.Filters, string, readonly string[], (v: string) => number][] = [
    ["kind", "Kind", m.KINDS.filter((k) => all.some((r) => r.finding.front.kind === k)), countBy((r) => r.finding.front.kind)],
    ["status", "Status", m.STATUSES.filter((s) => s !== "duplicate"), countBy((r) => r.finding.front.status)],
    ["scenario", "Scenario", scenarios, countBy((r) => r.finding.front.scenario)],
    ["viewport", "Viewport", viewports, countBy((r) => r.finding.front.viewport)],
  ];
  const tokens = (["verdict", "kind", "status", "scenario", "viewport"] as const).flatMap((k) => m.list(f[k]).map((v) => [k, v] as const));
  const clear = () => set({ verdict: undefined, severity: undefined, kind: undefined, status: undefined, scenario: undefined, viewport: undefined, q: undefined });

  const row = (fr: m.Parsed, duplicates: m.Parsed[] = [], dup = false) => (
    <div key={fr.id} className={`frow ${dup ? "dup" : ""}`}>
      <span className="shot">{fr.front.evidence[0] && <img src={evidenceUrl(run.id, fr.front.evidence[0])} alt="" loading="lazy" />}</span>
      <div className="text">
        <span className="t">
          <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: fr.id }} search={(s) => s}>{fr.title ?? "(no title)"}</Link>
        </span>
        <span className="where">
          <Severity severity={fr.front.severity} />
          <span className="kind">{fr.front.kind}</span>
          <span>{fr.front.scenario} · <span className="mono">{fr.front.viewport}</span> · {fr.front.route}</span>
        </span>
        {!!duplicates.length && (
          <Link to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: fr.id }} search={(s) => s} className="dups">
            +{m.plural(duplicates.length, "duplicate")}
          </Link>
        )}
      </div>
      <span className="side">
        <StatusChip front={fr.front} runId={run.id} />
        <CopyButton text={filePath(index, run, fr.path)} icon={<CopyIcon />} ariaLabel={`Copy path of ${fr.id}`} />
      </span>
    </div>
  );

  const filtered = !!(f.verdict || f.severity || f.kind || f.status || f.scenario || f.viewport || f.q);
  const clean = run.session?.status === "done" && !c.fail;
  return (
    <section className="sect findings">
      <header>
        <h2>Findings</h2>
        <span className="meta">{m.plural(c.findings, "finding")} · {c.duplicates} {c.duplicates === 1 ? "duplicate" : "duplicates"} folded in{filtered ? ` · ${visible.length} shown` : ""}</span>
      </header>
      {!all.length ? (
        clean ? <Plate title="Clean sailing."><p>No findings, and every case passed.</p></Plate> : <p className="meta">No findings{run.session?.status === "running" ? " yet" : ""}.</p>
      ) : (
        <>
          <div className="fbar">
            <div className="seg" role="group" aria-label="Severity">
              <button type="button" aria-pressed={!f.severity} onClick={() => set({ severity: undefined })}>All <span className="n">{c.findings}</span></button>
              {m.SEVERITIES.filter((s) => c[s]).map((s) => (
                <button key={s} type="button" className={s} aria-pressed={m.list(f.severity).includes(s)} onClick={() => set({ severity: m.toggled(f.severity, s) })}>
                  <i className="sq" />{cap(s)} <span className="n">{c[s]}</span>
                </button>
              ))}
            </div>
            <details className="filter">
              <summary className="btn ghost">+ Filter</summary>
              <div className="pop">
                {facets.map(([key, label, values, count]) =>
                  values.length ? (
                    <div key={key} role="group" aria-label={label} className="facet">
                      <span className="label">{label}</span>
                      {values.map((v) => (
                        <button key={v} type="button" className="btn sm" aria-pressed={m.list(f[key]).includes(v)} onClick={() => set({ [key]: m.toggled(f[key], v) })}>
                          <span className={key === "viewport" ? "mono" : ""}>{v}</span> <span className="n">{count(v)}</span>
                        </button>
                      ))}
                    </div>
                  ) : null,
                )}
              </div>
            </details>
            {tokens.map(([k, v]) => (
              <button key={`${k}:${v}`} type="button" className="token" aria-label={`Remove filter ${k} ${v}`} onClick={() => set({ [k]: m.toggled(f[k], v) })}>
                <span className="meta">{k}</span> {v} <span aria-hidden="true">×</span>
              </button>
            ))}
            <span className="grow" />
            <Switch checked={dups} onChange={(on) => set({ dups: on ? undefined : "0" })}>Duplicates</Switch>
            <input ref={search} className="search" type="search" placeholder="Search  /" aria-label="Search findings: title, id, route" value={f.q ?? ""} onChange={(e) => set({ q: e.target.value || undefined })} />
          </div>
          <div className="card flist">
            {!visible.length && (
              <div className="nomatch">
                <p>No finding matches these filters.</p>
                <button type="button" className="btn" onClick={clear}>Clear filters</button>
              </div>
            )}
            {visible.flatMap(({ finding, duplicates }) => [row(finding, duplicates), ...(dups ? duplicates.map((d) => row(d, [], true)) : [])])}
          </div>
        </>
      )}
    </section>
  );
}

function Matrix({ run, session, f }: { run: StudioRun; session: Session; f: m.Filters }) {
  const mx = m.matrix(session);
  return (
    <section className="sect">
      <header>
        <h2>Scenarios</h2>
        <span className="meta">{m.plural(session.scenarios.length, "scenario")} × {m.plural(mx.viewports.length, "viewport")} · a verdict judges the Pass line only</span>
      </header>
      <div className="card scroll">
        <table className="matrix">
          <thead>
            <tr>
              <th scope="col">Scenario</th>
              {mx.viewports.map((vp) => <th key={vp} scope="col" className="vp">{vp}</th>)}
            </tr>
          </thead>
          <tbody>
            {mx.rows.map(({ scenario, cells }) => (
              <tr key={scenario.name}>
                <th scope="row">
                  {scenario.name}
                  <small className="pass-line">Pass: {scenario.pass}</small>
                  {scenario.account && <small className="mono">Account: {scenario.account}</small>}
                </th>
                {cells.map((cell, i) => (
                  <td key={i}>
                    {!cell.caseId ? (
                      <span className="meta">–</span>
                    ) : (
                      <div className={`cell ${f.verdict && cell.verdict?.result !== f.verdict ? "dim" : ""}`}>
                        <VerdictChip kind={cell.verdict?.result ?? "none"} />
                        {!!cell.verdict?.findings.length && (
                          <div className="ids">
                            {cell.verdict.findings.map((id) => (
                              <Link key={id} to="/runs/$runId/findings/$findingId" params={{ runId: run.id, findingId: id }} search={(s) => s}>{id}</Link>
                            ))}
                          </div>
                        )}
                        {cell.verdict?.note && <p className="note" title={cell.verdict.note}>{cell.verdict.note}</p>}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RunScreen({ index, run }: { index: StudioIndex; run: StudioRun }) {
  const f = useSearch({ strict: false }) as m.Filters;
  const navigate = useNavigate();
  const set: Set = (patch) => navigate({ to: "/runs/$runId", params: { runId: run.id }, search: (s: m.Filters) => ({ ...s, ...patch }), replace: true } as never);
  return (
    <div className="body">
      <Rail index={index} current={run.id} />
      <main className="run">
        <Head index={index} run={run} f={f} set={set} />
        <Attention run={run} />
        <Since run={run} />
        <Findings index={index} run={run} f={f} set={set} />
        {run.session && <Matrix run={run} session={run.session} f={f} />}
      </main>
    </div>
  );
}
