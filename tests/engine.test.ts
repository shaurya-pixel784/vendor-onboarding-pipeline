import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRESETS, loadPreset } from '../src/data/presets';
import { buildSeedRuns } from '../src/data/seed';
import { extractPdfText } from '../src/lib/pdf';
import { runPipeline } from '../src/engine/pipeline';
import { compareNames } from '../src/engine/names';
import { COUNTRIES, isPlaceholder, tidyId } from '../src/engine/countries';
import { ibanParts, ibanProblem, sameAccount, validAba } from '../src/engine/bank';
import { detectType, parseDate, parseFields } from '../src/engine/documents';
import { parseSubmission, toJson } from '../src/engine/intake';
import type { LlmClient, Run, Submission } from '../src/engine/types';

const NOW = new Date('2026-12-28T10:00:00Z');
const readPdf = async (n: string) => extractPdfText(new Uint8Array(readFileSync(`samples/${n}.pdf`)));
let vendors: Run[];
let happy: Submission;
const preset = (id: string) => loadPreset(PRESETS.find((p) => p.id === id)!, readPdf);
const run = (s: Submission, activeVendors = vendors, llm?: LlmClient) => runPipeline(s, { now: NOW, activeVendors, llm });
/** The happy path with one thing changed. */
const vary = (change: (s: Submission) => void) => { const s = structuredClone(happy); change(s); return s; };
const find = (r: Run, label: string) => r.stages.flatMap((s) => s.checks).find((c) => c.label.includes(label));

beforeAll(async () => {
  vendors = (await buildSeedRuns()).filter((r) => r.decision!.status === 'APPROVED');
  happy = await preset('happy');
});

describe('demo presets (real PDFs, full pipeline)', () => {
  for (const p of PRESETS) it(`${p.title} -> ${p.expected}`, async () => {
    const r = await run(await loadPreset(p, readPdf));
    expect(r.decision!.status, r.decision!.reasons.join('\n')).toBe(p.expected);
    expect(!!r.followUp).toBe(p.expected !== 'APPROVED');
  });

  it('happy path is clean, and stays approved when run twice', async () => {
    const first = await run(happy);
    expect(first.stages.map((s) => s.status)).toEqual(Array(6).fill('passed'));
    expect((await run(happy, [first, ...vendors])).decision!.status).toBe('APPROVED');
  });
  it('duplicate: names the other vendor to the buyer but never to the applicant', async () => {
    const r = await run(await preset('duplicate'));
    expect(find(r, 'Duplicate bank account')!.reason).toContain('Harborline');
    expect(r.followUp!.body).not.toContain('Harborline');
    expect(r.followUp!.withheld.join()).toContain('Harborline');
  });
  it('documents: asks for the W-9 and the current certificate, once each', async () => {
    const r = await run(await preset('documents'));
    expect(r.followUp!.checklist).toHaveLength(2);
    expect(r.followUp!.body).toContain('expired on 2025-06-30');
  });
  it('tax ID: shows the UK rule and recognises the US format', async () => {
    const r = await run(await preset('taxid'));
    expect(find(r, 'Tax ID format')!.reason).toContain('United States EIN');
    expect(r.followUp!.checklist).toHaveLength(1);
  });
  it('is deterministic', async () => {
    const strip = (r: Run) => JSON.stringify({ d: r.decision, c: r.stages.map((s) => s.checks) }).replaceAll(r.id, '');
    const s = await preset('mismatch');
    expect(strip(await run(s))).toBe(strip(await run(s)));
  });
});

describe('decision rules beyond the presets', () => {
  const cases: [string, (s: Submission) => void, string][] = [
    ['empty submission', (s) => { Object.assign(s, parseSubmission('{"company":{}}')); }, 'PENDING'],
    ['one missing field', (s) => { s.company.address = ' '; }, 'PENDING'],
    ['typo in the holder name', (s) => { s.banking.accountHolder = 'Brightwater Analytcs LLC'; }, 'PENDING'],
    ['different legal form', (s) => { s.banking.accountHolder = 'Brightwater Analytics Inc'; }, 'PENDING'],
    ['punctuation only', (s) => { s.banking.accountHolder = 'BRIGHTWATER ANALYTICS, L.L.C.'; }, 'APPROVED'],
    ['personal account', (s) => { s.banking.accountHolder = 'Daniel Mercer'; }, 'REJECTED'],
    ['account in the DBA', (s) => { s.company.dba = 'Bluefin Data'; s.banking.accountHolder = 'Bluefin Data'; }, 'PENDING'],
    ['placeholder EIN', (s) => { s.tax.idNumber = '12-3456789'; }, 'REJECTED'],
    ['unassigned EIN prefix', (s) => { s.tax.idNumber = '07-4417096'; }, 'REJECTED'],
    ['bad routing checksum', (s) => { s.banking.routingNumber = '111904724'; }, 'PENDING'],
    ['unsupported country', (s) => { s.company.country = 'Brazil'; }, 'PENDING'],
    ['no documents', (s) => { s.documents = []; }, 'PENDING'],
    ['scanned document', (s) => { s.documents[2].text = ''; }, 'PENDING'],
    ['letter for another account', (s) => { s.banking.accountNumber = '4471028837'; }, 'PENDING'],
    ['duplicate tax ID, other company', (s) => { s.tax.idNumber = '58-2209417'; }, 'REJECTED'],
    ['duplicate bank from another country', (s) => { s.company.country = 'CA'; s.banking.accountNumber = '6650193408'; }, 'REJECTED'],
  ];
  for (const [name, change, expected] of cases) it(`${name} -> ${expected}`, async () => {
    const r = await run(vary(change));
    expect(r.decision!.status, r.decision!.reasons.join('\n')).toBe(expected);
    if (expected !== 'APPROVED') expect(r.followUp!.checklist.length).toBeGreaterThan(0);
  });

  it('changed bank details for a known vendor need a call-back', async () => {
    const known = await run(happy);
    const r = await run(vary((s) => { s.banking.accountNumber = '5550001234'; s.documents[2].text = s.documents[2].text!.replace('4471028836', '5550001234'); }), [known]);
    expect(r.decision!.status).toBe('PENDING');
    expect(find(r, 'Bank details changed')).toBeTruthy();
  });
});

describe('LLM guardrails', () => {
  const llm = (answer: Record<string, unknown>): LlmClient => ({ label: 'fake', completeJson: async () => answer });
  const unlabelled = (s: Submission) => { s.documents[2].text = 'Bank Verification Letter\nWe confirm that Brightwater Analytics LLC banks with us.\nRef 4471 0288 36'; };

  it('discards values that are not in the document', async () => {
    const r = await run(vary((s) => { s.documents[1].text = 'Certificate of Incorporation\nissued to Some Other Firm'; }), vendors, llm({ entityName: 'Brightwater Analytics LLC' }));
    expect(r.decision!.status).toBe('PENDING');
  });
  it('reads unlabelled letters without an LLM when the declared values are in the text', async () => {
    expect((await run(vary(unlabelled))).decision!.status).toBe('APPROVED');
  });
  it('falls back to the template when the LLM fails, with the same decision', async () => {
    const broken: LlmClient = { label: 'x', completeJson: async () => { throw new Error('down'); } };
    const r = await run(await preset('mismatch'), vendors, broken);
    expect(r.decision!.status).toBe('REJECTED');
    expect(r.followUp!.author).toBe('template');
  });
  it('keeps the rule-based checklist when the LLM writes the email', async () => {
    const r = await run(await preset('documents'), vendors, llm({ opening: 'Thank you for your submission, we need a little more.', closing: 'We will review again once we hear from you.' }));
    expect(r.followUp!.author).toBe('llm');
    for (const item of r.followUp!.checklist) expect(r.followUp!.body).toContain(item);
  });
});

describe('building blocks', () => {
  it('every documented example ID passes its own rule', () => {
    for (const c of COUNTRIES) for (const t of c.taxIds) {
      const id = tidyId(t.example);
      expect(t.pattern.test(id), `${c.code} ${t.type}`).toBe(true);
      expect(t.verify?.(id) ?? null, `${c.code} ${t.type}`).toBeNull();
      expect(isPlaceholder(id), `${c.code} ${t.type}`).toBe(false);
    }
  });
  it('accepts published real-format IDs and rejects a one-digit change', () => {
    const verify = (c: string, t: string, id: string) => COUNTRIES.find((x) => x.code === c)!.taxIds.find((x) => x.type === t)!.verify!(id);
    for (const [c, t, good, bad] of [['GB', 'VAT', 'GB980780684', 'GB980780685'], ['DE', 'VAT', 'DE136695976', 'DE136695977'], ['FR', 'VAT', 'FR40303265045', 'FR41303265045'], ['AU', 'ABN', '51824753556', '51824753557'], ['IN', 'GSTIN', '27AAPFU0939F1ZV', '27AAPFU0939F1ZW'], ['GB', 'UTR', '1955839661', '2955839661']]) {
      expect(verify(c, t, good), good).toBeNull();
      expect(verify(c, t, bad), bad).not.toBeNull();
    }
  });
  it('validates bank coordinates', () => {
    expect(validAba('021000021')).toBe(true);
    expect(validAba('021000022')).toBe(false);
    expect(ibanProblem('GB82 WEST 1234 5698 7654 32')).toBeNull();
    expect(ibanProblem('GB82 WEST 1234 5698 7654 33')).not.toBeNull();
  });
  it('never matches empty or non-Latin names by accident', () => {
    expect(compareNames('株式会社東京', '株式会社大阪').verdict).not.toBe('exact');
    expect(compareNames('', '').verdict).toBe('mismatch');
    expect(compareNames('Müller & Söhne GmbH', 'Muller and Sohne GmbH').verdict).toBe('equivalent');
  });
  it('parses dates and rejects impossible ones', () => {
    expect(parseDate('March 4, 2027')).toBe('2027-03-04');
    expect(parseDate('04/03/2027', 'GB')).toBe('2027-03-04');
    expect(parseDate('04/03/2027', 'US')).toBe('2027-04-03');
    expect(parseDate('31 February 2027')).toBeUndefined();
  });
  it('types documents by their title, not later mentions', () => {
    expect(detectType('Form W-9\nForeign persons use Form W-8BEN')).toBe('W9');
    expect(detectType('Form W-8BEN-E')).toBe('W8BENE');
    expect(parseFields('Account holder: A Ltd\nExpiry date:\n1 May 2030', 'GB')).toMatchObject({ entityName: 'A Ltd', expiryDate: '2030-05-01' });
  });
  it('reads the procurement export layout (company_details, banking_info, ...)', async () => {
    const make = (change: (d: any) => void = () => {}) => {
      const d = {
        company_details: { legal_name: 'Fernhill Media Corp', dba_name: null, country: 'United States', address: '1 Hill Rd, Boise, ID', contact_email: 'ap@fernhill.example' },
        banking_info: { account_holder_name: 'Fernhill Media Corp', bank_name: 'Sample Bank', account_number: '5512340987', routing_number: '111904723', iban: null },
        tax_registration: { tax_id_type: 'EIN', tax_id_number: '82-5510394' },
        compliance_documents: ['W-9', 'Certificate of Incorporation', 'Bank Verification Letter'].map((doc_type) => ({ doc_type, file_name: `${doc_type}.pdf`, entity_name_on_doc: 'Fernhill Media Corp', expiry_date: null as string | null, verified: true })),
      };
      change(d);
      return run(parseSubmission(JSON.stringify(d)));
    };
    const ok = await make();
    expect(ok.decision!.status, ok.decision!.reasons.join('\n')).toBe('APPROVED');
    expect(find(ok, 'Bank Verification Letter: account')!.outcome).toBe('advisory');
    // The vendor's own "verified" flag must not rescue a mismatched document.
    expect((await make((d) => { d.compliance_documents[2].entity_name_on_doc = 'Dana Cole'; })).decision!.status).toBe('REJECTED');
    const insurance = await make((d) => { d.compliance_documents[1] = { ...d.compliance_documents[1], doc_type: 'Certificate of Insurance', expiry_date: '2025-05-01' }; });
    expect(insurance.decision!.status).toBe('PENDING');
    expect(insurance.followUp!.checklist.join()).toContain('Certificate of Insurance');
    const pan = await make((d) => { d.company_details.country = 'India'; d.tax_registration = { tax_id_type: 'GSTIN', tax_id_number: 'AAPFU0939F' }; });
    expect(find(pan, 'Tax ID format')!.reason).toContain('India PAN');
  });
  it('holds an IBAN that disagrees with the separate account details', async () => {
    const uk = await preset('taxid');
    Object.assign(uk.tax, { idType: 'VAT', idNumber: 'GB 418 2736 48' });
    uk.documents[0].text = uk.documents[0].text!.replace('35-7719042', 'GB418273648');
    const bank = (accountNumber: string, routingNumber = '') => { const s = structuredClone(uk); Object.assign(s.banking, { accountNumber, routingNumber }); return run(s); };
    expect((await bank('')).decision!.status).toBe('APPROVED'); // nothing to compare
    expect((await bank('48210395', '40-12-76')).decision!.status).toBe('APPROVED');
    for (const r of [await bank('48210396', '40-12-76'), await bank('48210395', '20-00-00')]) {
      expect(r.decision!.status).toBe('PENDING');
      expect(find(r, 'IBAN vs account number')!.outcome).toBe('pending');
      expect(r.followUp!.checklist).toHaveLength(1);
    }
    const parts = (iban: string) => ibanParts(iban)!.account;
    expect(sameAccount(parts('DE89370400440532013000'), '532013000')).toBe(true); // leading zero ignored
    expect(parts('FR1420041010050500013M02606')).toBe('0500013M026');
  });
  it('sends abbreviated names to review, not rejection', () => {
    expect(compareNames('Silverline Packaging Incorporated', 'Silverline Pkg Inc.').verdict).toBe('review');
    expect(compareNames('Apex Logistics LLC', 'Apex Global Holdings').verdict).toBe('mismatch');
  });
  it('round-trips JSON and explains bad input', async () => {
    expect((await run(parseSubmission(toJson(happy)))).decision!.status).toBe('APPROVED');
    expect(() => parseSubmission('{oops')).toThrow('not valid JSON');
    expect(() => parseSubmission('[1]')).toThrow('single object');
  });
});
