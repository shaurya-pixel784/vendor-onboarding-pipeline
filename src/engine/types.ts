/** Shared vocabulary of the pipeline. Start here when reading the engine. */

export type DocType = 'W9' | 'W8BENE' | 'W8BEN' | 'INCORPORATION' | 'BANK_LETTER' | 'UNKNOWN';

/** What we need to know about a document, however we learned it. Dates are YYYY-MM-DD. */
export interface DocFields {
  entityName?: string;
  taxId?: string;
  accountNumber?: string;
  issueDate?: string;
  expiryDate?: string;
}

export interface VendorDocument {
  id: string;
  fileName: string;
  /** The type the vendor says it is. */
  declaredType: DocType;
  /** The vendor's own name for the document, kept when it is not a type we know. */
  declaredLabel?: string;
  /** Real files carry `text` (parsed in stage 4). Simulated / JSON docs carry `fields`. */
  text?: string;
  fields?: DocFields;
  readError?: string;
}

export interface Submission {
  company: { legalName: string; dba: string; country: string; address: string; contactEmail: string };
  banking: { accountHolder: string; bankName: string; accountNumber: string; routingNumber: string; iban: string };
  tax: { idType: string; idNumber: string };
  documents: VendorDocument[];
}

/**
 * Every check ends in exactly one outcome, and the outcome alone drives the decision:
 *   reject   -> forces REJECTED
 *   pending  -> forces PENDING (unless something else rejects)
 *   advisory -> shown to the buyer, never changes the decision
 *   pass / skip -> no effect
 */
export type Outcome = 'pass' | 'advisory' | 'pending' | 'reject' | 'skip';

export interface Check {
  label: string;
  outcome: Outcome;
  /** Buyer-facing reasoning. May contain sensitive findings; never sent to the vendor. */
  reason: string;
  /** The exact values that were compared. */
  values?: [label: string, value: string][];
  /** The rule applied, in plain words. */
  rule?: string;
  /** Vendor-facing instruction. Must be safe to send outside the company. */
  action?: string;
  /** Checks sharing a key describe the same problem, so the vendor is asked only once. */
  issueKey?: string;
  /** Something the vendor email deliberately leaves out, and why. */
  withheld?: string;
}

export type StageStatus = 'waiting' | 'running' | 'passed' | 'warning' | 'failed';

export interface StageResult {
  id: number;
  name: string;
  purpose: string;
  status: StageStatus;
  checks: Check[];
  computeMs?: number;
}

export type DecisionStatus = 'APPROVED' | 'PENDING' | 'REJECTED';

export interface Decision {
  status: DecisionStatus;
  headline: string;
  reasons: string[];
  riskScore: number;
  riskLevel: 'Low' | 'Medium' | 'High';
}

export interface FollowUp {
  to: string;
  subject: string;
  body: string;
  checklist: string[];
  withheld: string[];
  /** Who wrote the opening and closing. The checklist always comes from the rules. */
  author: 'template' | 'llm';
  note?: string;
}

export interface Run {
  id: string;
  startedAt: string;
  /** Pre-loaded sample history, as opposed to a run made by the user. */
  sample?: boolean;
  submission: Submission;
  stages: StageResult[];
  decision?: Decision;
  followUp?: FollowUp;
}

/** Everything a stage may depend on. Passing `now` in keeps every run reproducible. */
export interface StageContext {
  submission: Submission;
  today: string;
  /** Previously approved vendors, used for duplicate screening. */
  activeVendors: Run[];
  llm?: LlmClient;
}

export interface LlmClient {
  label: string;
  completeJson(system: string, user: string): Promise<Record<string, unknown>>;
}
