import type { Decision, FollowUp, LlmClient, StageResult, Submission } from './types';
import { POLICY } from './policy';

/**
 * Stage 6, part 2: the vendor email.
 * The checklist is assembled from the failed checks, word for word. The LLM may only
 * write the opening and closing, so it can never drop, soften or invent a requirement.
 */

const WRITER_PROMPT = `You write the opening and closing of an email from a procurement team to a vendor.
Tone: polite, plain, brief. Reply with JSON only: {"opening": string, "closing": string}.
The opening (at most 60 words, no greeting) states the outcome and introduces the numbered list that follows it. The closing (at most 40 words, no sign-off) says what happens next.
Do not list or alter the requirements. Do not mention fraud, suspicion, scores or other companies. Do not promise approval or add deadlines beyond those given.`;

/** Vendor-safe instructions, one per underlying problem, most severe first. */
export function buildChecklist(stages: StageResult[]): string[] {
  const checks = stages.flatMap((s) => s.checks).filter((c) => c.action);
  const ordered = [...checks.filter((c) => c.outcome === 'reject'), ...checks.filter((c) => c.outcome === 'pending')];
  const seen = new Set<string>();
  return ordered.filter((c) => { const k = c.issueKey ?? c.action!; return seen.has(k) ? false : !!seen.add(k); }).map((c) => c.action!);
}

export async function writeFollowUp(runId: string, s: Submission, decision: Decision, stages: StageResult[], llm?: LlmClient): Promise<FollowUp | undefined> {
  if (decision.status === 'APPROVED') return undefined;
  const pending = decision.status === 'PENDING';
  const company = s.company.legalName.trim() || 'your company';
  const checklist = buildChecklist(stages);

  let opening = pending
    ? `Thank you for submitting ${company} for vendor onboarding. We have reviewed your submission and cannot approve it yet. Please complete the following:`
    : `Thank you for submitting ${company} for vendor onboarding. We have reviewed your submission and cannot approve it. If you wish to reapply, please address the following:`;
  let closing = pending
    ? `Please reply with the items above within ${POLICY.replyDays} business days. We will re-check your submission as soon as we receive them.`
    : 'A new submission will be reviewed from the start. If you believe this decision is wrong, reply to this email and a member of our team will look into it.';

  let author: FollowUp['author'] = 'template';
  let note = 'Written from the built-in template (no LLM key set).';
  if (llm) {
    try {
      const facts = JSON.stringify({ company, outcome: pending ? 'more information needed' : 'not approved, may reapply', numberOfItems: checklist.length, replyWithinBusinessDays: pending ? POLICY.replyDays : null });
      const draft = await llm.completeJson(WRITER_PROMPT, facts);
      const ok = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 20 && v.length < 700 && !/fraud|suspic|risk score/i.test(v);
      if (!ok(draft.opening) || !ok(draft.closing)) throw new Error('draft failed the safety check');
      [opening, closing] = [draft.opening.trim(), draft.closing.trim()];
      author = 'llm';
      note = `Opening and closing written by ${llm.label}. Checklist produced by the rules.`;
    } catch (e) {
      note = `Built-in template used because the LLM was unavailable: ${(e as Error).message}.`;
    }
  }

  return {
    to: s.company.contactEmail.trim(),
    subject: pending ? `Action needed: vendor onboarding for ${company} (${runId})` : `Vendor onboarding for ${company}: not approved (${runId})`,
    body: [`Hello,`, opening, checklist.map((c, i) => `${i + 1}. ${c}`).join('\n\n'), closing, `Reference: ${runId}`, 'Kind regards,\nProcurement Operations'].join('\n\n'),
    checklist, author, note,
    withheld: [...new Set(stages.flatMap((x) => x.checks).flatMap((c) => (c.withheld ? [c.withheld] : [])))],
  };
}
