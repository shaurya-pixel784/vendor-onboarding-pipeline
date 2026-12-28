import type { Check, DocType, StageContext, VendorDocument } from '../types';
import { findCountry, taxKey } from '../countries';
import { compareNames, percent } from '../names';
import { accountKey, compact, mask } from '../bank';
import { parseDate, readDocument, type ReadResult } from '../documents';
import { DOC_LABEL, POLICY, requiredDocuments } from '../policy';

type Read = VendorDocument & ReadResult;

/**
 * Stage 4: open every document and verify presence, type, expiry and entity.
 * Document problems are usually fixable (PENDING). The exception is a bank letter that
 * names a different account holder: that is the same fraud signal as in stage 3.
 */
export async function checkDocuments(ctx: StageContext): Promise<Check[]> {
  const { submission: s, llm } = ctx;
  const country = findCountry(s.company.country)?.code ?? '';
  const form = { legalName: s.company.legalName, taxId: s.tax.idNumber, account: s.banking.iban || s.banking.accountNumber };
  const docs: Read[] = await Promise.all(s.documents.map(async (d) => ({ ...d, ...(await readDocument(d, country, form, llm)) })));

  const out: Check[] = [];
  const used = new Set<string>();
  for (const { slot, accepts } of requiredDocuments(country)) {
    const name = accepts.map((t) => DOC_LABEL[t]).join(' or ');
    // If two versions are attached, verify the one that stays valid longest.
    const matches = docs.filter((d) => accepts.includes(d.type)).sort((a, b) => (b.fields.expiryDate ?? '9999').localeCompare(a.fields.expiryDate ?? '9999'));
    const doc = matches[0];
    if (!doc) {
      out.push(missingCheck(slot, name, accepts, docs, used, s.company.country ? findCountry(s.company.country)?.name ?? s.company.country : 'this'));
      continue;
    }
    matches.forEach((m) => used.add(m.id));
    out.push(...verify(doc, ctx, country));
  }

  for (const d of docs.filter((x) => !used.has(x.id))) {
    out.push(d.type === 'UNKNOWN' && d.declaredLabel && d.text === undefined
      ? extraCheck(d, ctx.today, country)
      : d.type === 'UNKNOWN'
      ? {
          label: d.fileName, outcome: 'pending', reason: d.readError ?? (d.text?.trim() ? 'The file was read, but it is not a recognised document type.' : 'No readable text was found. It may be a scan or a photo.'),
          values: [['Declared as', DOC_LABEL[d.declaredType]], ['Read by', d.method]],
          action: `Replace "${d.fileName}": we could not read or recognise it. Send a text-based PDF, not a scan or photo.`,
        }
      : { label: d.fileName, outcome: 'advisory', reason: `${DOC_LABEL[d.type]} is not required for this vendor. It was not used.` });
  }
  return out;
}

/** A named document we did not ask for. Harmless if current, but an expired one needs replacing. */
function extraCheck(d: Read, today: string, country: string): Check {
  const expiry = d.fields.expiryDate && parseDate(d.fields.expiryDate, country);
  const values: [string, string][] = [['File', d.fileName], ['Submitted as', d.declaredLabel!], ['Expiry date', d.fields.expiryDate ?? 'None stated']];
  return expiry && expiry < today
    ? {
        label: `${d.declaredLabel}: expiry`, outcome: 'pending', values, rule: 'Documents must be valid on the day of review',
        reason: `Expired on ${expiry}. It is also not one of the required documents, so it does not fill a gap.`,
        action: `Your ${d.declaredLabel} (${d.fileName}) expired on ${expiry}. Send a current one.`,
      }
    : { label: `${d.declaredLabel}: not required`, outcome: 'advisory', values, reason: `${d.declaredLabel} is not one of the required documents, so it was not used in place of one.` };
}

/** JSON and simulated documents carry only a summary, so a number may simply not be stated. */
const notStated = (label: string, what: string): Check => ({
  label, outcome: 'advisory', reason: `The submission's summary of this document does not state the ${what}, so it could not be compared. Check it on the original.`,
});

function missingCheck(slot: string, name: string, accepts: DocType[], docs: Read[], used: Set<string>, country: string): Check {
  // A wrong tax form deserves a specific explanation, not just "missing".
  const wrong = slot === 'Tax form' ? docs.find((d) => ['W9', 'W8BEN', 'W8BENE'].includes(d.type)) : undefined;
  if (wrong) {
    used.add(wrong.id);
    const why = accepts.includes('W9')
      ? `${DOC_LABEL[wrong.type]} certifies foreign status, so a US company cannot use it.`
      : 'Form W-9 is only for US persons, so a non-US company cannot use it.';
    return {
      label: `${slot}: correct form`, outcome: 'pending', issueKey: 'tax-form', reason: `Wrong form attached. ${why}`,
      values: [['Company country', country], ['Expected', name], ['Attached', `${DOC_LABEL[wrong.type]} (${wrong.fileName})`]],
      rule: 'US vendors submit a W-9. All others submit a W-8 series form.',
      action: `Replace the ${DOC_LABEL[wrong.type]} with a signed ${name}. ${why}`,
    };
  }
  // The vendor may have put a different document in this slot.
  const mislabelled = docs.find((d) => accepts.includes(d.declaredType) && d.type !== d.declaredType);
  return {
    label: `${slot}: present`, outcome: 'pending',
    reason: mislabelled ? `"${mislabelled.fileName}" was submitted as ${DOC_LABEL[mislabelled.declaredType]}, but its content is: ${DOC_LABEL[mislabelled.type]}.` : `No ${name} was attached.`,
    values: [['Expected', name], ['Received', docs.map((d) => DOC_LABEL[d.type]).join(', ') || 'Nothing']],
    action: `Attach your ${name}.${mislabelled ? ` The file "${mislabelled.fileName}" is not one.` : ''}`,
  };
}

function verify(doc: Read, { submission: s, today }: StageContext, country: string): Check[] {
  const name = DOC_LABEL[doc.type];
  const out: Check[] = [{
    label: `${name}: type`, outcome: 'pass', reason: 'The right document for this vendor.',
    values: [['File', doc.fileName], ['Detected type', name], ['Read by', doc.method]],
  }];

  // W-8BEN is the individual version. Accepted by policy, but the buyer should know.
  if (doc.type === 'W8BEN') out.push({ label: `${name}: version`, outcome: 'advisory', reason: 'W-8BEN is the version for individuals. Companies normally file W-8BEN-E.' });

  // --- Entity ---
  const entity = doc.fields.entityName;
  if (!entity) {
    out.push({ label: `${name}: entity`, outcome: 'pending', reason: 'The company name could not be read from the document.', action: `Send a text-based PDF of your ${name} that clearly shows your company's legal name.` });
  } else if (s.company.legalName.trim()) {
    const r = compareNames(s.company.legalName, entity);
    const isBank = doc.type === 'BANK_LETTER';
    // A letter in the declared trading name is explainable, as in stage 3.
    const heldInDba = !!s.company.dba.trim() && ['exact', 'equivalent'].includes(compareNames(s.company.dba, entity).verdict);
    const values: [string, string][] = [['Legal name', s.company.legalName], [isBank ? 'Holder on letter' : 'Name on document', entity], ['Similarity', percent(r.score)]];
    if (r.verdict === 'exact' || r.verdict === 'equivalent') out.push({ label: `${name}: entity`, outcome: 'pass', reason: r.explanation, values });
    else if (isBank && r.verdict === 'mismatch' && !heldInDba) {
      out.push({
        label: `${name}: entity`, outcome: 'reject', reason: `The bank itself names a different account holder. ${r.explanation}`, values, issueKey: 'bank-holder',
        action: `The bank letter names "${entity}" as the account holder. To reapply, provide an account held by "${s.company.legalName}", with a matching bank verification letter.`,
      });
    } else {
      out.push({
        label: `${name}: entity`, outcome: 'pending', reason: isBank && heldInDba ? 'The bank letter is in the trading name (DBA), not the legal name.' : r.explanation, values, issueKey: isBank ? 'bank-holder' : undefined,
        action: `Your ${name} is in the name of "${entity}", but you registered as "${s.company.legalName}". Send a ${name} in the registered name, or evidence of the name change.`,
      });
    }
  }

  // --- Expiry ---
  if (doc.fields.expiryDate) {
    const expiry = parseDate(doc.fields.expiryDate, country);
    const days = expiry ? Math.round((Date.parse(expiry) - Date.parse(today)) / 86_400_000) : 0;
    const values: [string, string][] = [['Expiry date', expiry ?? doc.fields.expiryDate], ['Checked on', today]];
    if (!expiry) out.push({ label: `${name}: expiry`, outcome: 'pending', reason: 'The expiry date is not a readable date.', values, action: `Confirm the expiry date of your ${name}. We could not read "${doc.fields.expiryDate}".` });
    else if (days < 0) {
      out.push({
        label: `${name}: expiry`, outcome: 'pending', reason: `Expired ${-days} days ago.`, values, rule: 'Documents must be valid on the day of review',
        action: `Your ${name} expired on ${expiry}. Send a current one, issued by your company registry.`.replace(', issued by your company registry', doc.type === 'INCORPORATION' ? ', issued by your company registry' : ''),
      });
    } else if (days <= POLICY.expiryWarningDays) out.push({ label: `${name}: expiry`, outcome: 'advisory', reason: `Valid, but expires in ${days} days.`, values });
    else out.push({ label: `${name}: expiry`, outcome: 'pass', reason: `Valid for another ${days} days.`, values });
  } else out.push({ label: `${name}: expiry`, outcome: 'pass', reason: 'The document states no expiry date.' });

  // --- Cross-references back to the form ---
  const { taxId, accountNumber } = doc.fields;
  if ((doc.type === 'W9' || doc.type === 'W8BENE' || doc.type === 'W8BEN') && taxId && s.tax.idNumber.trim()) {
    const same = taxKey(taxId) === taxKey(s.tax.idNumber);
    const values: [string, string][] = [['Tax ID on form', s.tax.idNumber], ['Tax ID on document', taxId]];
    out.push(same
      ? { label: `${name}: tax ID`, outcome: 'pass', reason: 'Matches the tax ID on the submission.', values }
      : { label: `${name}: tax ID`, outcome: 'pending', reason: 'The tax ID on the document differs from the submission.', values, action: `The tax ID on your ${name} (${taxId}) differs from the one you submitted (${s.tax.idNumber}). Confirm which is correct and send a corrected form.` });
  } else if (doc.type === 'W9' && !taxId && doc.text === undefined) {
    out.push(notStated(`${name}: tax ID`, 'tax ID'));
  } else if (doc.type === 'W9' && !taxId) {
    out.push({ label: `${name}: tax ID`, outcome: 'pending', reason: 'No taxpayer number could be read from the W-9.', action: 'Send a completed Form W-9 that shows your taxpayer identification number.' });
  }
  if (doc.type === 'BANK_LETTER') {
    const onForm = accountKey(s.banking);
    if (!accountNumber && doc.text === undefined) out.push(notStated(`${name}: account`, 'account number'));
    else if (!accountNumber) out.push({ label: `${name}: account`, outcome: 'pending', reason: 'No account number could be read from the letter.', action: 'Send a bank letter that shows the account number, or at least its last 4 digits.' });
    else if (onForm) {
      // Banks often mask the number ("****4821"), so compare the visible ending.
      const onLetter = compact(accountNumber).replace(/^X+/, '').replace(/^0+(?=\w)/, '');
      const same = onLetter.length >= 4 && (onLetter.endsWith(onForm) || onForm.endsWith(onLetter));
      const values: [string, string][] = [['Account on form', mask(onForm)], ['Account on letter', mask(accountNumber)]];
      out.push(same
        ? { label: `${name}: account`, outcome: 'pass', reason: 'Matches the account on the submission.', values }
        : { label: `${name}: account`, outcome: 'pending', reason: 'The letter confirms a different account from the one submitted.', values, action: `Your bank letter covers account ${mask(accountNumber)}, but you submitted account ${mask(onForm)}. Send a letter for the submitted account, or correct the account number.` });
    }
  }
  return out;
}
