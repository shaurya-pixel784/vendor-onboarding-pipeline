import type { Check, LlmClient, Run, StageContext, StageResult, StageStatus, Submission } from './types';
import { checkCompleteness } from './stages/1-completeness';
import { checkTaxId } from './stages/2-tax-id';
import { checkBank } from './stages/3-bank';
import { checkDocuments } from './stages/4-documents';
import { checkRisk } from './stages/5-risk';
import { decide, distinct } from './decision';
import { writeFollowUp } from './followup';

interface StageDefinition { name: string; purpose: string; run: (ctx: StageContext) => Check[] | Promise<Check[]> }

export const STAGES: StageDefinition[] = [
  { name: 'Schema & completeness', purpose: 'Is everything we need here?', run: checkCompleteness },
  { name: 'Tax ID validation', purpose: 'Is this a plausible tax ID for the declared country?', run: checkTaxId },
  { name: 'Entity & bank cross-reference', purpose: 'Does the bank account belong to this company?', run: checkBank },
  { name: 'Compliance documents', purpose: 'Are the documents present, correct, current and in the right name?', run: checkDocuments },
  { name: 'Duplicate & risk screening', purpose: 'Have we seen this tax ID or bank account before?', run: checkRisk },
];
const FINAL = { name: 'Decision & follow-up', purpose: 'What is the outcome, and what must the vendor do?' };

export interface PipelineOptions {
  activeVendors: Run[];
  now?: Date;
  id?: string;
  llm?: LlmClient;
  /** Called with a fresh snapshot after every step: this is what drives the live view. */
  onUpdate?: (run: Run) => void;
  /** Pause between steps so people can follow along. 0 runs at full speed. */
  paceMs?: number;
}

const stageStatus = (checks: Check[]): StageStatus =>
  checks.some((c) => c.outcome === 'reject') ? 'failed'
  : checks.some((c) => c.outcome === 'pending' || c.outcome === 'advisory') ? 'warning' : 'passed';

const newId = (now: Date) => `VO-${now.toISOString().slice(2, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

/**
 * Runs all stages in order. A failure never stops the run: later stages still execute,
 * so the vendor gets every problem in one email instead of one per round trip.
 */
export async function runPipeline(submission: Submission, opts: PipelineOptions): Promise<Run> {
  const now = opts.now ?? new Date();
  const pause = (share = 1) => (opts.paceMs ? new Promise((r) => setTimeout(r, opts.paceMs! * share)) : undefined);
  const stages: StageResult[] = [...STAGES, FINAL].map((s, i) => ({ id: i + 1, name: s.name, purpose: s.purpose, status: 'waiting', checks: [] }));
  const run: Run = { id: opts.id ?? newId(now), startedAt: now.toISOString(), submission, stages };
  const emit = () => opts.onUpdate?.(structuredClone(run));
  const ctx: StageContext = { submission, today: now.toISOString().slice(0, 10), activeVendors: opts.activeVendors, llm: opts.llm };

  for (const [i, def] of STAGES.entries()) {
    const stage = stages[i];
    stage.status = 'running';
    emit();
    await pause();
    const t0 = performance.now();
    let checks: Check[];
    try {
      checks = await def.run(ctx);
    } catch (e) {
      // Fail safe: a check that crashes must never let a vendor through.
      checks = [{ label: 'Internal error', outcome: 'pending', reason: `This stage could not finish: ${(e as Error).message}`, action: 'No action needed from you yet. Our team will review your submission manually.' }];
    }
    stage.computeMs = performance.now() - t0;
    for (const c of checks) { stage.checks.push(c); emit(); await pause(0.5); }
    stage.status = stageStatus(checks);
    emit();
  }

  const last = stages[5];
  last.status = 'running';
  emit();
  await pause();
  const t0 = performance.now();
  const decision = decide(stages);
  const followUp = await writeFollowUp(run.id, submission, decision, stages, opts.llm);
  last.computeMs = performance.now() - t0;
  const count = (o: Check['outcome']) => String(distinct(stages.slice(0, 5), o).length);
  last.checks.push({
    label: 'Decision rule', outcome: decision.status === 'APPROVED' ? 'pass' : decision.status === 'PENDING' ? 'pending' : 'reject',
    reason: `${decision.status}. ${decision.headline}`,
    values: [['Blocking findings', count('reject')], ['Fixable findings', count('pending')], ['Notes', count('advisory')], ['Risk score', `${decision.riskScore} of 100 (${decision.riskLevel})`]],
    rule: 'Any blocking finding rejects. Otherwise any fixable finding holds as pending. Otherwise approve.',
  });
  last.checks.push(followUp
    ? { label: 'Vendor email', outcome: 'pass', reason: `Drafted with ${followUp.checklist.length} action${followUp.checklist.length === 1 ? '' : 's'}. ${followUp.note}` }
    : { label: 'Vendor email', outcome: 'skip', reason: 'Not needed: the vendor is approved.' });
  last.status = { APPROVED: 'passed', PENDING: 'warning', REJECTED: 'failed' }[decision.status] as StageStatus;
  run.decision = decision;
  run.followUp = followUp;
  emit();
  return run;
}
