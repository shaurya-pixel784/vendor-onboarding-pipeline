import { useRef, useState } from 'react';
import type { DecisionStatus, Run } from '../engine/types';
import { countryName } from '../engine/countries';
import { STATUS_TEXT, StatusBadge, formatTime } from './bits';

const FILTERS: ('ALL' | DecisionStatus)[] = ['ALL', 'APPROVED', 'PENDING', 'REJECTED'];
/** The labels of the most serious findings: enough to triage without opening the run. */
function issues(r: Run): string {
  const all = r.stages.slice(0, 5).flatMap((s) => s.checks);
  const found = [...all.filter((c) => c.outcome === 'reject'), ...all.filter((c) => c.outcome === 'pending')].map((c) => c.label);
  return found.length ? found.slice(0, 2).join('; ') + (found.length > 2 ? `; ${found.length - 2} more` : '') : 'No issues';
}

export function Dashboard({ runs, onReset, resetDisabled }: { runs: Run[]; onReset: () => void; resetDisabled: boolean }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('ALL');
  const [country, setCountry] = useState('');
  const [wasReset, setWasReset] = useState(false);
  const onlySamples = runs.length > 0 && runs.every((r) => r.sample);
  const dialog = useRef<HTMLDialogElement>(null);
  const count = (s: (typeof FILTERS)[number]) => (s === 'ALL' ? runs.length : runs.filter((r) => r.decision?.status === s).length);

  const q = query.trim().toLowerCase();
  const rows = runs.filter((r) =>
    (status === 'ALL' || r.decision?.status === status) && (!country || r.submission.company.country === country) &&
    (!q || [r.id, r.submission.company.legalName, r.submission.company.dba, r.submission.tax.idNumber, r.submission.company.contactEmail, issues(r)].join(' ').toLowerCase().includes(q)));

  return (
    <>
      <div className="section-head"><h1>Onboarding history</h1><button className="btn" disabled={resetDisabled} onClick={() => dialog.current!.showModal()}>Reset history</button></div>
      {onlySamples && (
        <p className="notice flush" role="status">
          {wasReset ? 'History reset. Your runs were deleted. ' : ''}The {runs.length} records below are built-in sample vendors, and they always stay. The "Shared bank account" demo needs Harborline Freight to detect the duplicate.
        </p>
      )}
      <div className="stats" role="group" aria-label="Filter by status">
        {FILTERS.map((s) => (
          <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)} className={`stat edge-${s.toLowerCase()}`}>
            <span>{s === 'ALL' ? 'Total runs' : STATUS_TEXT[s]}</span><b>{count(s)}</b>
          </button>
        ))}
      </div>
      <div className="filters">
        <label className="field"><span>Search</span><input type="search" placeholder="Vendor, tax ID, run ID or issue" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        <label className="field"><span>Country</span><select value={country} onChange={(e) => setCountry(e.target.value)}><option value="">All countries</option>{[...new Set(runs.map((r) => r.submission.company.country).filter(Boolean))].map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></label>
      </div>
      {rows.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Vendor</th><th>Country</th><th>Time</th><th>Status</th><th>Risk and issues</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><b>{r.submission.company.legalName || 'Unnamed vendor'}</b><small>{r.id}{r.sample && ' (sample data)'}</small></td>
              <td>{countryName(r.submission.company.country)}</td>
              <td className="nowrap">{formatTime(r.startedAt)}</td>
              <td>{r.decision && <StatusBadge status={r.decision.status} />}</td>
              <td><b>{r.decision?.riskLevel}</b><small>{issues(r)}</small></td>
              <td className="nowrap"><a className="btn" href={`#/run/${r.id}`}>{r.followUp ? 'View log and email' : 'View log'}</a></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty"><h2>No matching runs</h2><p>Change the search or filters to see more.</p></div>}
      <dialog ref={dialog}>
        <h2>Reset history?</h2><p>This deletes all the runs you made in this browser. The three built-in sample vendors stay, because duplicate screening needs approved vendors to compare against.</p>
        <div className="row end"><button className="btn" onClick={() => dialog.current!.close()}>Keep history</button><button className="btn danger" onClick={() => { onReset(); setWasReset(true); setQuery(''); setStatus('ALL'); setCountry(''); dialog.current!.close(); }}>Reset history</button></div>
      </dialog>
    </>
  );
}
