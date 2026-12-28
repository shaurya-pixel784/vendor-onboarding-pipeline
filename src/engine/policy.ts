import type { DocType } from './types';

/** Every tunable business rule in one place. Change policy here, not in the stages. */
export const POLICY = {
  /**
   * Name similarity (0 to 1). Names equal after normalisation always pass.
   * At or above `nameReview` a person should clarify; below it, treat as another entity.
   */
  nameReview: 0.7,
  /** Warn the buyer when a document expires within this many days. */
  expiryWarningDays: 30,
  /** Reply window quoted to vendors in PENDING emails. */
  replyDays: 10,
  /** Points per finding for the 0-100 risk score. Informational: it never decides. */
  riskPoints: { reject: 60, pending: 20, advisory: 5 },
  freeEmailDomains: ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com'],
};

export const DOC_LABEL: Record<DocType, string> = {
  W9: 'Form W-9',
  W8BENE: 'Form W-8BEN-E',
  W8BEN: 'Form W-8BEN',
  INCORPORATION: 'Certificate of Incorporation',
  BANK_LETTER: 'Bank Verification Letter',
  UNKNOWN: 'Unrecognised document',
};

/** US vendors certify tax status on a W-9; everyone else uses the W-8 series. */
export function requiredDocuments(country: string): { slot: string; accepts: DocType[] }[] {
  return [
    { slot: 'Tax form', accepts: country === 'US' ? ['W9'] : ['W8BENE', 'W8BEN'] },
    { slot: 'Company registration', accepts: ['INCORPORATION'] },
    { slot: 'Bank proof', accepts: ['BANK_LETTER'] },
  ];
}
