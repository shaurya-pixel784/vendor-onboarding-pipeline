import type { DecisionStatus, Outcome, StageStatus } from '../engine/types';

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

export const STATUS_TEXT: Record<DecisionStatus, string> = { APPROVED: 'Approved', PENDING: 'Pending', REJECTED: 'Rejected' };
export const StatusBadge = ({ status }: { status: DecisionStatus }) => (
  <span className={`badge badge-${status.toLowerCase()}`}><Mark kind={status} />{STATUS_TEXT[status]}</span>
);

export const formatTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
