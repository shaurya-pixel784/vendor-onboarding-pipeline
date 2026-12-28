import type { Check, StageContext } from '../types';
import { findCountry } from '../countries';
import { requiredDocuments } from '../policy';

/** Stage 1: is everything we need actually here? Anything missing is fixable, so PENDING. */
export function checkCompleteness({ submission: s }: StageContext): Check[] {
  const pack = findCountry(s.company.country);
  const out: Check[] = [];

  const groups: [string, [string, string][]][] = [
    ['Company details', [['Legal name', s.company.legalName], ['Country', s.company.country], ['Registered address', s.company.address], ['Contact email', s.company.contactEmail]]],
    ['Tax registration', [['Tax ID type', s.tax.idType], ['Tax ID number', s.tax.idNumber]]],
    ['Bank details', bankFields()],
  ];

  function bankFields(): [string, string][] {
    const base: [string, string][] = [['Account holder name', s.banking.accountHolder], ['Bank name', s.banking.bankName]];
    const local: [string, string][] = [['Account number', s.banking.accountNumber], [pack?.bank.routingLabel ?? 'Routing number', s.banking.routingNumber]];
    const useLocal = pack ? pack.bank.scheme === 'local' || (pack.bank.localAllowed && !s.banking.iban && s.banking.accountNumber) : !s.banking.iban;
    return [...base, ...(useLocal ? local : [['IBAN', s.banking.iban] as [string, string]])];
  }

  for (const [group, fields] of groups) {
    const missing = fields.filter(([, v]) => !v.trim()).map(([k]) => k);
    out.push(missing.length
      ? {
          label: group, outcome: 'pending', reason: `Missing: ${missing.join(', ')}.`,
          values: fields.map(([k, v]) => [k, v.trim() ? 'Provided' : 'Missing']),
          action: `Provide the missing ${group.toLowerCase()}: ${missing.join(', ')}.`,
        }
      : { label: group, outcome: 'pass', reason: `All ${fields.length} required fields are filled in.` });
  }

  const email = s.company.contactEmail.trim();
  if (email) {
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email);
    out.push(ok
      ? { label: 'Contact email format', outcome: 'pass', reason: `${email} is a well-formed address.` }
      : { label: 'Contact email format', outcome: 'pending', reason: `"${email}" is not a valid email address.`, action: 'Provide a valid contact email address.' });
  }

  if (s.company.country.trim()) {
    out.push(pack
      ? { label: 'Country supported', outcome: 'pass', reason: `Using the ${pack.name} rule pack for tax ID, bank and document rules.` }
      : {
          label: 'Country supported', outcome: 'pending',
          reason: `There is no rule pack for "${s.company.country}". A person must verify the tax ID and bank format.`,
          action: `Confirm the country of registration ("${s.company.country}" was submitted) and attach your official tax registration certificate for manual review.`,
        });
  }

  const required = requiredDocuments(pack?.code ?? '');
  out.push({
    label: 'Documents received', outcome: s.documents.length ? 'pass' : 'advisory',
    reason: `${s.documents.length} attached; ${required.length} required. Stage 4 opens and verifies each one.`,
    values: s.documents.map((d, i) => [`File ${i + 1}`, d.fileName]),
  });
  return out;
}
