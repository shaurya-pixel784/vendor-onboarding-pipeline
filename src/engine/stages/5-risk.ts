import type { Check, Run, StageContext } from '../types';
import { findCountry, taxKey } from '../countries';
import { compareNames, parseName } from '../names';
import { accountKey, mask } from '../bank';
import { POLICY } from '../policy';

/** Stage 5: compare against vendors we already pay, then look for softer warning signs. */
export function checkRisk({ submission: s, activeVendors }: StageContext): Check[] {
  const country = findCountry(s.company.country)?.code;
  const tax = taxKey(s.tax.idNumber);
  const account = accountKey(s.banking);

  const relations = activeVendors.map((v) => ({
      vendor: v,
      // Tax numbers are only unique within a country. Bank accounts are compared across
      // all countries, so changing the declared country cannot dodge the check.
      sameTax: !!tax && findCountry(v.submission.company.country)?.code === country && taxKey(v.submission.tax.idNumber) === tax,
      sameBank: account.length >= 5 && accountKey(v.submission.banking) === account,
      name: compareNames(s.company.legalName, v.submission.company.legalName).verdict,
    }));
  const isSameName = (n: string) => n === 'exact' || n === 'equivalent';
  const describe = (v: Run): [string, string][] => [['Existing vendor', v.submission.company.legalName], ['Approved in run', v.id]];

  const out: Check[] = [];

  // --- Tax ID ---
  const taxHit = relations.find((r) => r.sameTax && !isSameName(r.name)) ?? relations.find((r) => r.sameTax);
  if (!tax) out.push({ label: 'Duplicate tax ID', outcome: 'skip', reason: 'No tax ID to compare.' });
  else if (!taxHit) out.push({ label: 'Duplicate tax ID', outcome: 'pass', reason: `Not used by any of the ${activeVendors.length} approved records.` });
  else if (isSameName(taxHit.name)) {
    out.push({ label: 'Duplicate tax ID', outcome: 'pass', reason: 'Same company and tax ID as an approved vendor. Treated as a re-verification, not a duplicate.', values: describe(taxHit.vendor) });
  } else {
    const close = taxHit.name === 'review';
    out.push({
      label: 'Duplicate tax ID', outcome: close ? 'pending' : 'reject', issueKey: 'duplicate-tax',
      reason: `Tax ID ${s.tax.idNumber} already belongs to ${taxHit.vendor.submission.company.legalName}${close ? ', which has a similar name. Possible name change or repeat registration' : ''}.`,
      values: [['Submitted by', s.company.legalName], ...describe(taxHit.vendor), ['Shared tax ID', s.tax.idNumber]],
      rule: 'One tax ID belongs to one legal entity',
      action: close
        ? 'Confirm whether your company is already registered with us under a similar name. If your name has changed, send the official change-of-name certificate.'
        : 'We could not accept the tax ID supplied for your company. To reapply, send your official tax registration certificate showing your legal name and tax ID.',
      withheld: `That the tax ID matches ${taxHit.vendor.submission.company.legalName} (${taxHit.vendor.id}).`,
    });
  }

  // --- Bank account ---
  const bankHits = relations.filter((r) => r.sameBank);
  const bankHit = bankHits.find((r) => !r.sameTax) ?? bankHits[0];
  const knownVendor = relations.filter((r) => r.sameTax && isSameName(r.name));
  if (!account) out.push({ label: 'Duplicate bank account', outcome: 'skip', reason: 'No bank account to compare.' });
  else if (bankHit && !bankHit.sameTax) {
    out.push({
      label: 'Duplicate bank account', outcome: 'reject', issueKey: 'duplicate-bank',
      reason: `Account ${mask(account)} is already paid as ${bankHit.vendor.submission.company.legalName}. Two vendors sharing one account is a classic sign of a fictitious vendor.`,
      values: [['Submitted by', s.company.legalName], ...describe(bankHit.vendor), ['Shared account', mask(account)], ['Tax ID (new / existing)', `${s.tax.idNumber || '(blank)'} / ${bankHit.vendor.submission.tax.idNumber}`]],
      rule: 'A bank account can belong to only one active vendor',
      action: `We could not accept the bank account supplied for "${s.company.legalName}". To reapply, provide a different account held solely by your company, with a verification letter signed by your bank.`,
      withheld: `That the account is already registered to ${bankHit.vendor.submission.company.legalName} (${bankHit.vendor.id}). Telling the applicant would leak another vendor's data and warn a possible fraudster.`,
    });
  } else if (!bankHit && knownVendor.length) {
    const known = knownVendor[0].vendor;
    out.push({
      label: 'Bank details changed', outcome: 'pending',
      reason: 'An approved vendor is submitting a new bank account. Changed bank details are the most common invoice fraud, so confirm by phone using a number already on file.',
      values: [...describe(known), ['Account on file', mask(accountKey(known.submission.banking))], ['New account', mask(account)]],
      action: 'You submitted bank details that differ from those we hold. Our team will call your registered contact to confirm. Do not send bank changes by email.',
    });
  } else out.push({ label: 'Duplicate bank account', outcome: 'pass', reason: bankHit ? 'Same account as this vendor’s approved record.' : `Not used by any of the ${activeVendors.length} approved records.` });

  // --- Soft signals: visible to the buyer, never decisive ---
  const domain = s.company.contactEmail.split('@')[1]?.trim().toLowerCase();
  if (domain) {
    const words = parseName(s.company.legalName).core.concat(parseName(s.company.dba).core).filter((w) => w.length > 3);
    if (POLICY.freeEmailDomains.includes(domain)) {
      out.push({ label: 'Contact email domain', outcome: 'advisory', reason: `${domain} is a free email provider, which is unusual for an established company.` });
    } else if (words.length && !words.some((w) => domain.replace(/[^\p{L}\p{N}]/gu, '').includes(w))) {
      out.push({ label: 'Contact email domain', outcome: 'advisory', reason: `The domain ${domain} does not resemble the company name.` });
    } else out.push({ label: 'Contact email domain', outcome: 'pass', reason: `${domain} is consistent with the company name.` });
  }
  return out;
}
