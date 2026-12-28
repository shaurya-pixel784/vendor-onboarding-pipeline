import type { Check, Decision, StageResult } from './types';
import { POLICY } from './policy';

/** Findings of one kind, counting a problem once even if several checks noticed it. */
export function distinct(stages: StageResult[], outcome: Check['outcome']): Check[] {
  const seen = new Set<string>();
  return stages.flatMap((s) => s.checks).filter((c) => c.outcome === outcome).filter((c) => {
    const key = c.issueKey ?? c.label;
    return seen.has(key) ? false : !!seen.add(key);
  });
}

/**
 * Stage 6, part 1: the decision. The whole policy is three lines:
 *   any reject  -> REJECTED
 *   any pending -> PENDING
 *   otherwise   -> APPROVED
 * No score and no LLM takes part, so the same submission always gets the same answer.
 */
export function decide(stages: StageResult[]): Decision {
  const of = (o: Check['outcome']) => distinct(stages, o);
  const [rejects, pendings, advisories] = [of('reject'), of('pending'), of('advisory')];

  const status = rejects.length ? 'REJECTED' : pendings.length ? 'PENDING' : 'APPROVED';
  const p = POLICY.riskPoints;
  // Many small gaps make a form incomplete, not dangerous: only a blocking finding scores High.
  const riskScore = Math.min(rejects.length ? 100 : 55, rejects.length * p.reject + pendings.length * p.pending + advisories.length * p.advisory);

  const passed = stages.flatMap((s) => s.checks).filter((c) => c.outcome === 'pass').length;
  const headline = {
    APPROVED: `All ${passed} checks passed${advisories.length ? `, with ${advisories.length} note${advisories.length > 1 ? 's' : ''} for the buyer` : ''}. This vendor can be paid.`,
    PENDING: `${pendings.length} item${pendings.length > 1 ? 's need' : ' needs'} action from the vendor before approval.`,
    REJECTED: `${rejects.length} blocking finding${rejects.length > 1 ? 's' : ''}. Do not pay this vendor.`,
  }[status];

  return {
    status, headline, riskScore, riskLevel: riskScore >= 60 ? 'High' : riskScore >= 20 ? 'Medium' : 'Low',
    reasons: [...rejects, ...pendings, ...advisories].map((c) => `${c.label}: ${c.reason}`),
  };
}
