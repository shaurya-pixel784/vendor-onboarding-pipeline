import { useState } from 'react';
import type { Check, FollowUp, Run, StageResult, Submission } from '../engine/types';
import { countryName } from '../engine/countries';
import { Mark, STATUS_TEXT, formatTime } from './bits';

const STAGE_WORD = { waiting: 'Waiting', running: 'Running', passed: 'Passed', warning: 'Warning', failed: 'Failed' };

/** Shows a run stage by stage. The same view serves live runs and the audit trail. */
export function RunView({ run, onEdit }: { run?: Run; onEdit: (s: Submission) => void }) {
  const [showAll, setShowAll] = useState(false);
  if (!run) {
    return <div className="empty"><h1>No run to show</h1><p>Start a demo scenario or submit a vendor, and each check appears here as it happens.</p><a className="btn primary" href="#/new">New submission</a></div>;
  }
  const { decision, followUp } = run;
  const c = run.submission.company;

  return (
    <>
      <div className="section-head">
        <div>
          <h1>{c.legalName || 'Unnamed vendor'}</h1>
          <p className="meta">{countryName(c.country)} <span>{run.id}</span> <span>{formatTime(run.startedAt)}</span>{run.sample && <span>Sample data</span>}</p>
        </div>
        {decision && (
          <div className="row">
            <button className="btn" onClick={() => onEdit(run.submission)}>Edit and resubmit</button>
            <button className="btn" onClick={() => download(run)}>Export audit log</button>
          </div>
        )}
      </div>

      <ol className="stepper">
        {run.stages.map((s) => <li key={s.id} className={s.status} aria-current={s.status === 'running' ? 'step' : undefined}><Mark kind={s.status} /><span>{s.name}<small>{s.id === 6 && decision ? STATUS_TEXT[decision.status] : STAGE_WORD[s.status]}</small></span></li>)}
      </ol>

      <div aria-live="polite" className="live-region">
        {decision && (
          <section className={`decision ${decision.status.toLowerCase()}`}>
            <Mark kind={decision.status} />
            <div><h2>{STATUS_TEXT[decision.status]}</h2><p>{decision.headline}</p></div>
            <p className="risk">Risk: <b>{decision.riskLevel}</b><small>{decision.riskScore} of 100</small></p>
          </section>
        )}
      </div>

      <div className={followUp ? 'split' : undefined}>
        <section aria-label="Stage log">
          <div className="section-head small"><h2>Verification log</h2>{decision && <button className="btn quiet" onClick={() => setShowAll(!showAll)}>{showAll ? 'Collapse passed stages' : 'Show every detail'}</button>}</div>
          {run.stages.map((s) => <Stage key={`${s.id}-${showAll}`} stage={s} forceOpen={showAll} />)}
        </section>
        {followUp && <Email email={followUp} />}
      </div>
    </>
  );
}

function Stage({ stage, forceOpen }: { stage: StageResult; forceOpen: boolean }) {
  // Open while running and when something needs attention; the user's click wins after that.
  const [choice, setChoice] = useState<boolean>();
  const open = choice ?? (forceOpen || stage.status === 'running' || stage.status === 'warning' || stage.status === 'failed');
  const problems = stage.checks.filter((c) => c.outcome === 'reject' || c.outcome === 'pending').length;
  const notes = stage.checks.filter((c) => c.outcome === 'advisory').length;
  const summary = stage.status === 'waiting' ? 'Waiting' : stage.status === 'running' ? 'Running'
    : stage.id === 6 ? 'Complete'
    : problems ? `${problems} of ${stage.checks.length} checks need attention`
    : `${stage.checks.length} checks done${notes ? `, ${notes} note${notes > 1 ? 's' : ''}` : ''}`;
  return (
    <article className={`stage ${stage.status}`}>
      <button className="stage-head" aria-expanded={open} disabled={stage.status === 'waiting'} onClick={() => setChoice(!open)}>
        <Mark kind={stage.status} />
        <span className="stage-title"><b>{stage.id}. {stage.name}</b><small>{stage.purpose}</small></span>
        <span className="stage-sum">{summary}{stage.computeMs !== undefined && <small>computed in {stage.computeMs < 1 ? 'under 1' : Math.round(stage.computeMs)} ms</small>}</span>
      </button>
      {open && stage.checks.length > 0 && <ul className="checks">{stage.checks.map((c, i) => <CheckRow key={i} check={c} />)}</ul>}
    </article>
  );
}

const OUTCOME_WORD: Record<Check['outcome'], string> = { pass: 'Passed', advisory: 'Note', pending: 'Fix needed', reject: 'Blocking', skip: 'Skipped' };

function CheckRow({ check }: { check: Check }) {
  return (
    <li className={`check ${check.outcome}`}>
      <Mark kind={check.outcome} />
      <div>
        <p className="check-title"><b>{check.label}</b> <span className="outcome">{OUTCOME_WORD[check.outcome]}</span></p>
        <p>{check.reason}</p>
        {!!check.values?.length && <dl>{check.values.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {check.rule && <p className="rule">Rule: {check.rule}</p>}
      </div>
    </li>
  );
}

function Email({ email }: { email: FollowUp }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); setCopied('Copied'); } catch { setCopied('Copy was blocked. Select the text instead.'); }
    setTimeout(() => setCopied(''), 2500);
  };
  return (
    <section className="email" aria-label="Vendor email" id="email">
      <div className="section-head small"><h2>Email to the vendor</h2></div>
      <div className="panel">
        <dl className="mail-head"><div><dt>To</dt><dd>{email.to || 'No contact email was provided'}</dd></div><div><dt>Subject</dt><dd>{email.subject}</dd></div></dl>
        <div className="mail-body">{email.body}</div>
        <div className="row">
          <button className="btn primary" onClick={copy}>Copy email</button>
          <a className="btn" href={`mailto:${encodeURIComponent(email.to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`}>Open in email app</a>
          <span role="status">{copied}</span>
        </div>
        <p className="hint">{email.note} Nothing is sent automatically.</p>
      </div>
      {email.withheld.length > 0 && <div className="notice"><b>Left out of this email on purpose</b><ul>{email.withheld.map((w) => <li key={w}>{w}</li>)}</ul></div>}
    </section>
  );
}

function download(run: Run) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: `${run.id}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
