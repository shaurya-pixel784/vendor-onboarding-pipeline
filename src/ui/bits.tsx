import type { DecisionStatus, FollowUp, Outcome, StageResult, StageStatus } from '../engine/types';
import { useState } from 'react';

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5', cross: 'M7 7l10 10M17 7L7 17', alert: 'M12 6v7.5M12 17.6v.1', dash: 'M7 12h10', dot: 'M12 12v.01',
};
const ICONS: Record<string, keyof typeof PATHS> = {
  pass: 'check', passed: 'check', APPROVED: 'check', advisory: 'alert', pending: 'alert', warning: 'alert', PENDING: 'alert',
  reject: 'cross', failed: 'cross', REJECTED: 'cross', skip: 'dash', waiting: 'dot',
};
export function Mark({ kind }: { kind: Outcome | StageStatus | DecisionStatus }) {
  if (kind === 'running') return <span className="mark mark-running" aria-hidden="true" />;
  return (
    <span className={`mark mark-${kind.toLowerCase()}`} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d={PATHS[ICONS[kind]]} /></svg>
    </span>
  );
}

const GLYPHS = {
  new: 'M12 5v14M5 12h14', run: 'M4 12h4l3-7 4 14 2-7h3', dashboard: 'M4 20V10M10 20V4M16 20v-7M21 20H3', spark: 'M12 3l2.2 6.3L20.5 12l-6.3 2.7L12 21l-2.2-6.3L3.5 12l6.3-2.7z', mail: 'M3 6h18v12H3zM3 7l9 6.5L21 7', close: 'M6 6l12 12M18 6L6 18',
};
export const Glyph = ({ name }: { name: keyof typeof GLYPHS }) => <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d={GLYPHS[name]} /></svg>;

export const STATUS_TEXT: Record<DecisionStatus, string> = { APPROVED: 'Approved', PENDING: 'Pending', REJECTED: 'Rejected' };
export const STAGE_WORD: Record<StageStatus, string> = { waiting: 'Waiting', running: 'Running', passed: 'Passed', warning: 'Warning', failed: 'Failed' };
export const StatusBadge = ({ status }: { status: DecisionStatus }) => (
  <span className={`badge badge-${status.toLowerCase()}`}><Mark kind={status} />{STATUS_TEXT[status]}</span>
);

export const formatTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Six connected dots: how one run went, stage by stage, at table size. */
export const MiniTrack = ({ stages }: { stages: StageResult[] }) => (
  <span className="mini" role="img" aria-label={stages.map((s) => `${s.name}: ${STAGE_WORD[s.status]}`).join(', ')}>
    {stages.map((s) => <span key={s.id} title={`${s.id}. ${s.name}: ${STAGE_WORD[s.status]}`}><Mark kind={s.status} /></span>)}
  </span>
);

/** The drafted vendor email, used on the run page and in the dashboard panel. */
export function Email({ email }: { email: FollowUp }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); setCopied('Copied'); } catch { setCopied('Copy was blocked. Select the text instead.'); }
    setTimeout(() => setCopied(''), 2500);
  };
  return (
    <div className="email">
      <dl className="mail-head"><div><dt>To</dt><dd>{email.to || 'No contact email was provided'}</dd></div><div><dt>Subject</dt><dd><b>{email.subject}</b></dd></div></dl>
      <div className="mail-body">
        {email.body.split('\n\n').map((p, i) => {
          const item = p.match(/^(\d+)\. ([\s\S]*)$/);
          return item ? <p key={i} className="mail-item"><b>{item[1]}</b><span>{item[2]}</span></p> : <p key={i}>{p}</p>;
        })}
      </div>
      <div className="row">
        <button className="btn primary" onClick={copy}>{copied === 'Copied' ? 'Copied' : 'Copy email'}</button>
        <a className="btn" href={`mailto:${encodeURIComponent(email.to)}?subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`}>Open in email app</a>
        <span role="status" className={copied === 'Copied' ? 'sr' : ''}>{copied}</span>
      </div>
      <p className="hint">{email.note} Nothing is sent automatically.</p>
      {email.withheld.length > 0 && <div className="notice"><b>Left out of this email on purpose</b><ul>{email.withheld.map((w) => <li key={w}>{w}</li>)}</ul></div>}
    </div>
  );
}
