import type { Outcome, Run } from '../engine/types';
import { countryName } from '../engine/countries';
import { DOC_LABEL } from '../engine/policy';
import { mask } from '../engine/bank';

/** The vendor file: each submitted fact with the worst verdict any check has given it so far. */
export interface FileRow { group: string; label: string; value: string; verdict?: Outcome; mono?: boolean }

const SEVERITY: Outcome[] = ['skip', 'pass', 'advisory', 'pending', 'reject'];

export function vendorFile(run: Run): FileRow[] {
  const { company, tax, banking, documents } = run.submission;
  const checks = run.stages.slice(0, 5).flatMap((s) => s.checks);
  const worst = (test: (label: string, values: string[]) => boolean) =>
    checks.filter((c) => test(c.label, (c.values ?? []).map(([, v]) => v)))
      .reduce<Outcome | undefined>((w, c) => (!w || SEVERITY.indexOf(c.outcome) > SEVERITY.indexOf(w) ? c.outcome : w), undefined);
  /** A blank field is an open item as soon as stage 1 has looked at it. */
  const row = (group: string, label: string, value: string, labels: string[], mono = false): FileRow => ({
    group, label, value: value.trim() || 'Not provided', mono,
    verdict: !value.trim() && checks.length ? 'pending' : worst((l) => labels.includes(l)),
  });
  const account = banking.iban || banking.accountNumber;

  return [
    row('Company', 'Legal name', company.legalName, ['Company details']),
    row('Company', 'Country', company.country ? countryName(company.country) : '', ['Country supported']),
    row('Company', 'Contact', company.contactEmail, ['Contact email format', 'Contact email domain']),
    row('Tax', tax.idType || 'Tax ID', tax.idNumber, ['Tax ID type', 'Tax ID format', 'Tax ID authenticity', 'Duplicate tax ID'], true),
    row('Bank', 'Account holder', banking.accountHolder, ['Account holder vs legal name']),
    row('Bank', banking.iban ? 'IBAN' : 'Account', account ? mask(account) : '', ['Bank routing', 'IBAN check digits', 'IBAN vs account number', 'Bank country vs company country', 'Duplicate bank account', 'Bank details changed'], true),
    ...documents.map((d): FileRow => ({
      group: 'Documents', label: d.declaredLabel ?? DOC_LABEL[d.declaredType], value: d.fileName,
      verdict: worst((label, values) => label.startsWith(`${DOC_LABEL[d.declaredType]}:`) || label === d.fileName || (label !== 'Documents received' && values.some((v) => v.includes(d.fileName)))),
    })),
    ...checks.filter((c) => c.label.endsWith(': present')).map((c): FileRow => ({ group: 'Documents', label: c.label.replace(': present', ''), value: 'Missing', verdict: c.outcome })),
  ];
}
