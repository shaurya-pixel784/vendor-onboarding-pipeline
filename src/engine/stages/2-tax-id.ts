import type { Check, StageContext } from '../types';
import { findCountry, isPlaceholder, recogniseElsewhere, tidyId } from '../countries';

/**
 * Stage 2: is this a plausible tax ID for the declared country?
 *  - Wrong format  -> PENDING.  Usually an honest mistake (wrong ID, wrong country).
 *  - Right format but impossible number -> REJECTED. It looks right yet was never issued.
 */
export function checkTaxId({ submission: s }: StageContext): Check[] {
  const pack = findCountry(s.company.country);
  const id = tidyId(s.tax.idNumber);
  if (!id) return [{ label: 'Tax ID format', outcome: 'skip', reason: 'No tax ID to check. Stage 1 has already asked for it.' }];
  if (!pack) return [{ label: 'Tax ID format', outcome: 'skip', reason: 'No format rules for this country. Stage 1 has routed it to manual review.' }];

  const accepted = pack.taxIds.map((t) => `${t.type}: ${t.format}, e.g. ${t.example}`).join(' | ');
  const wanted = s.tax.idType.trim().toUpperCase();
  const rule = pack.taxIds.find((t) => t.type === wanted);
  const elsewhere = recogniseElsewhere(id, pack.code);
  // Right country, wrong box: e.g. a PAN entered as a GSTIN.
  const sibling = pack.taxIds.find((t) => t !== rule && t.pattern.test(id));
  const looksLike = rule && sibling ? `${pack.name} ${sibling.type}` : elsewhere;
  const values: [string, string][] = [['Declared country', pack.name], ['Submitted type', s.tax.idType || '(blank)'], ['Submitted number', id]];
  const out: Check[] = [];

  // 2a. Does this country issue that type of ID?
  if (!rule) {
    out.push({
      label: 'Tax ID type', outcome: 'pending', values, rule: `${pack.name} accepts ${accepted}`, issueKey: 'tax-id',
      reason: `${pack.name} does not issue "${s.tax.idType || 'unspecified'}" tax IDs.`,
      action: taxAction(),
    });
  } else out.push({ label: 'Tax ID type', outcome: 'pass', reason: `${rule.type} is issued in ${pack.name}.` });

  // 2b. Does the number have the right shape?
  const match = rule ?? pack.taxIds.find((t) => t.pattern.test(id));
  if (!match || !match.pattern.test(id)) {
    out.push({
      label: 'Tax ID format', outcome: 'pending', values, rule: `${pack.name} accepts ${accepted}`, issueKey: 'tax-id',
      reason: `"${id}" does not fit the ${rule ? `${pack.name} ${rule.type}` : pack.name} format.${looksLike ? ` It matches the ${looksLike} format.` : ''}`,
      action: taxAction(),
    });
    return out;
  }
  out.push({ label: 'Tax ID format', outcome: 'pass', values, rule: match.format, reason: `"${id}" fits the ${pack.name} ${match.type} format.` });

  // 2c. Could the number really have been issued?
  const problem = isPlaceholder(id) ? 'It is a placeholder: repeated or counting digits.' : match.verify?.(id) ?? null;
  out.push(problem
    ? {
        label: 'Tax ID authenticity', outcome: 'reject', values, rule: match.verifyLabel ?? 'No placeholder numbers', issueKey: 'tax-id',
        reason: `The format is right but the number cannot be genuine. ${problem}`,
        action: `The ${match.type} supplied could not be validated. To reapply, send the ${match.type} exactly as printed on your official tax registration document, with a copy of that document.`,
      }
    : {
        label: 'Tax ID authenticity', outcome: 'pass',
        reason: match.verify ? `Passed: ${match.verifyLabel}.` : `Not a placeholder. ${pack.name} publishes no check digit for ${match.type}, so only the format is proven.`,
      });
  return out;

  function taxAction() {
    return `Provide a valid ${pack!.name} tax ID. You submitted "${id}"${looksLike ? `, which matches the ${looksLike} format` : ''}. Accepted formats: ${pack!.taxIds.map((t) => `${t.type} (${t.format}, for example ${t.example})`).join(' or ')}. If your company is registered in another country, tell us which one.`;
  }
}
