import type { Submission } from './types';

/** Bank coordinate checks. These prove a number is well formed, not that the account exists. */

export const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** ABA checksum: 3-7-1 weights, total divisible by 10. */
export function validAba(routing: string): boolean {
  const weights = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  return /^\d{9}$/.test(routing) && !/^0+$/.test(routing) && weights.reduce((s, w, i) => s + w * Number(routing[i]), 0) % 10 === 0;
}

const IBAN_LENGTH: Record<string, number> = { GB: 22, DE: 22, FR: 27, IE: 22, NL: 18, ES: 24, IT: 27, BE: 16, CH: 21, AT: 20, PL: 28, SE: 24, PT: 25, LU: 20 };

/** ISO 13616: move the first 4 characters to the end, letters to numbers, mod 97 must be 1. */
export function ibanProblem(raw: string): string | null {
  const iban = compact(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return 'It does not have the shape of an IBAN.';
  const expected = IBAN_LENGTH[iban.slice(0, 2)];
  if (expected && iban.length !== expected) return `A ${iban.slice(0, 2)} IBAN has ${expected} characters; this one has ${iban.length}.`;
  let remainder = 0;
  for (const c of iban.slice(4) + iban.slice(0, 4)) {
    for (const d of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1 ? null : 'The check digits do not match the rest of the number.';
}

/** Where some countries place the bank code and account number inside the IBAN. */
const IBAN_PARTS: Record<string, { bankCode?: [number, number]; account: [number, number] }> = {
  GB: { bankCode: [8, 14], account: [14, 22] },
  DE: { account: [12, 22] },
  FR: { account: [14, 25] },
};

/** The local numbers an IBAN carries, or undefined for a country whose layout we do not know. */
export function ibanParts(raw: string): { bankCode?: string; account: string } | undefined {
  const iban = compact(raw);
  const at = IBAN_PARTS[iban.slice(0, 2)];
  return at && { bankCode: at.bankCode && iban.slice(...at.bankCode), account: iban.slice(...at.account) };
}

/** Leading zeros carry no meaning in an account number. */
export const sameAccount = (a: string, b: string) => compact(a).replace(/^0+/, '') === compact(b).replace(/^0+/, '');

/**
 * Identity of an account for duplicate screening. A UK IBAN contains the local account
 * number, so an IBAN and a sort code + account for the same account still collide.
 */
export function accountKey(b: Submission['banking']): string {
  const iban = compact(b.iban);
  if (iban) return iban.startsWith('GB') ? iban.slice(-8) : iban;
  return compact(b.accountNumber).replace(/^0+(?=\w)/, '');
}

export const mask = (raw: string) => { const c = compact(raw); return c ? `•••• ${c.slice(-4)}` : '(blank)'; };
