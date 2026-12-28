import { useEffect, useRef, useState } from 'react';
import type { DecisionStatus, Run } from '../engine/types';
import { countryName } from '../engine/countries';
import { STAGES } from '../engine/pipeline';
import { distinct } from '../engine/decision';
import { Email, Glyph, Mark, MiniTrack, STATUS_TEXT, StatusBadge, formatTime } from './bits';

const STATUSES: DecisionStatus[] = ['APPROVED', 'PENDING', 'REJECTED'];
const findings = (r: Run) => [...distinct(r.stages.slice(0, 5), 'reject'), ...distinct(r.stages.slice(0, 5), 'pending')];
/** The most serious findings: enough to triage without opening the run. */
function issues(r: Run): string {
  const found = findings(r).map((c) => c.label);
  return found.length ? found.slice(0, 2).join('; ') + (found.length > 2 ? `; ${found.length - 2} more` : '') : 'No issues';
}
const has = (r: Run, stage: number, outcome: 'reject' | 'pending') => r.stages[stage].checks.some((c) => c.outcome === outcome);
const actions = (n: number) => `${n} action${n === 1 ? '' : 's'}`;

export function Dashboard({ runs, onReset, resetDisabled }: { runs: Run[]; onReset: () => void; resetDisabled: boolean }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'ALL' | DecisionStatus>('ALL');
  const [stage, setStage] = useState<number>();
  const [country, setCountry] = useState('');
  const [wasReset, setWasReset] = useState(false);
  const [peek, setPeek] = useState<Run>();
  const onlySamples = runs.length > 0 && runs.every((r) => r.sample);
  const dialog = useRef<HTMLDialogElement>(null);
  const count = (s: DecisionStatus) => runs.filter((r) => r.decision?.status === s).length;
  const share = (n: number) => (runs.length ? Math.round((n / runs.length) * 100) : 0);

  const stops = STAGES.map((s, i) => {
    const rejected = runs.filter((r) => has(r, i, 'reject')).length;
    return { name: s.name, rejected, pending: runs.filter((r) => !has(r, i, 'reject') && has(r, i, 'pending')).length };
  });
  const most = Math.max(1, ...stops.map((s) => s.rejected + s.pending));

  const q = query.trim().toLowerCase();
  const rows = runs.filter((r) =>
    (status === 'ALL' || r.decision?.status === status) && (!country || r.submission.company.country === country) &&
    (stage === undefined || has(r, stage, 'reject') || has(r, stage, 'pending')) &&
    (!q || [r.id, r.submission.company.legalName, r.submission.company.dba, r.submission.tax.idNumber, r.submission.company.contactEmail, issues(r)].join(' ').toLowerCase().includes(q)));
  const clear = () => { setQuery(''); setStatus('ALL'); setCountry(''); setStage(undefined); };
  const filtered = q || status !== 'ALL' || country || stage !== undefined;

  return (
    <>
      <div className="section-head"><h1>Dashboard</h1><div className="row"><button className="btn" disabled={resetDisabled} onClick={() => dialog.current!.showModal()}>Reset history</button><a className="btn primary" href="#/new"><Glyph name="new" />New submission</a></div></div>
      {onlySamples && (
        <p className="notice flush" role="status">
          {wasReset ? 'History reset. Your runs were deleted. ' : ''}The {runs.length} records below are built-in sample vendors, and they always stay. The "Shared bank account" demo needs Harborline Freight to detect the duplicate.
        </p>
      )}

      <div className="overview">
        <section className="panel outcomes" aria-labelledby="out-h">
          <h2 id="out-h">Outcomes</h2>
          <button className="total" aria-pressed={status === 'ALL'} onClick={() => setStatus('ALL')}><b>{runs.length}</b><span>Total runs</span></button>
          <div className="sharebar" aria-hidden="true">{STATUSES.map((s) => count(s) > 0 && <i key={s} className={s.toLowerCase()} style={{ flexGrow: count(s) }} />)}</div>
          <div className="stats" role="group" aria-label="Filter by status">
            {STATUSES.map((s) => (
              <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? 'ALL' : s)}>
                <span><Mark kind={s} />{STATUS_TEXT[s]}</span><b>{count(s)}</b><small>{share(count(s))}%</small>
              </button>
            ))}
          </div>
        </section>
        <section className="panel" aria-labelledby="stop-h">
          <div className="file-head"><h2 id="stop-h">Where submissions get stopped</h2><span className="legend"><i className="pending" />Needs a fix <i className="rejected" />Blocked</span></div>
          <ul className="stops">
            {stops.map((s, i) => (
              <li key={s.name}><button aria-pressed={stage === i} onClick={() => setStage(stage === i ? undefined : i)} title={`${s.pending} need a fix, ${s.rejected} blocked. Click to filter.`}>
                <span>{s.name}</span>
                <span className="bar">{s.pending > 0 && <i className="pending" style={{ width: `${(s.pending / most) * 100}%` }} />}{s.rejected > 0 && <i className="rejected" style={{ width: `${(s.rejected / most) * 100}%` }} />}</span>
                <b>{s.pending + s.rejected}</b>
              </button></li>
            ))}
          </ul>
        </section>
      </div>

      <section className="panel history" aria-labelledby="hist-h">
        <div className="filters">
          <h2 id="hist-h">Run history <small>{filtered ? `${rows.length} of ${runs.length}` : runs.length}</small></h2>
          {filtered && <button className="btn quiet" onClick={clear}>Clear filters</button>}
          <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}><option value="">All countries</option>{[...new Set(runs.map((r) => r.submission.company.country).filter(Boolean))].map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select>
          <input type="search" aria-label="Search runs" placeholder="Search vendor, tax ID or issue" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {rows.length ? (
          <div className="table-wrap"><table>
            <thead><tr><th>Vendor</th><th>Decision</th><th>Stages 1 to 6</th><th>Risk and issues</th><th>Output</th><th>Time</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} onClick={() => setPeek(r)}>
                <td><button className="rowlink" onClick={(e) => { e.stopPropagation(); setPeek(r); }}>{r.submission.company.legalName || 'Unnamed vendor'}</button><small>{countryName(r.submission.company.country)}, {r.id}{r.sample && ' (sample data)'}</small></td>
                <td>{r.decision && <StatusBadge status={r.decision.status} />}</td>
                <td><MiniTrack stages={r.stages} /></td>
                <td><b>{r.decision?.riskLevel}</b><small>{issues(r)}</small></td>
                <td className="nowrap">{r.followUp ? <>Email drafted<small>{actions(r.followUp.checklist.length)} for the vendor</small></> : <>Cleared to pay<small>No email needed</small></>}</td>
                <td className="nowrap"><small>{formatTime(r.startedAt)}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="empty"><h2>No matching runs</h2><p>No run fits these filters.</p><button className="btn" onClick={clear}>Clear filters</button></div>}
      </section>

      {peek && <Peek run={peek} onClose={() => setPeek(undefined)} />}
      <dialog ref={dialog}>
        <h2>Reset history?</h2><p>This deletes all the runs you made in this browser. The three built-in sample vendors stay, because duplicate screening needs approved vendors to compare against.</p>
        <div className="row end"><button className="btn" onClick={() => dialog.current!.close()}>Keep history</button><button className="btn danger" onClick={() => { onReset(); setWasReset(true); clear(); dialog.current!.close(); }}>Reset history</button></div>
      </dialog>
    </>
  );
}

/** Side panel: one run's decision, reasons and email without leaving the dashboard. */
function Peek({ run, onClose }: { run: Run; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  const found = findings(run);
  return (
    <dialog ref={ref} className="drawer" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current!.close(); }}>
      <div className="drawer-in">
        <div className="drawer-head"><div><h2>{run.submission.company.legalName || 'Unnamed vendor'}</h2><p className="meta">{countryName(run.submission.company.country)} <span>{run.id}</span> <span>{formatTime(run.startedAt)}</span></p></div>
          <button className="btn quiet" aria-label="Close" onClick={() => ref.current!.close()}><Glyph name="close" /></button></div>
        <div className="row">{run.decision && <StatusBadge status={run.decision.status} />}<MiniTrack stages={run.stages} /></div>
        <p>{run.decision?.headline}</p>
        <a className="btn primary" href={`#/run/${run.id}`}>Open full run log</a>
        {found.length > 0 && <section><h3>Why</h3><ul className="why">{found.map((c, i) => <li key={i}><Mark kind={c.outcome} /><div><b>{c.label}</b><p>{c.reason}</p></div></li>)}</ul></section>}
        {run.followUp && <section><h3>Email to the vendor</h3><Email email={run.followUp} /></section>}
      </div>
    </dialog>
  );
}
