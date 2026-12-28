import type { DocFields, DocType, Submission, VendorDocument } from './types';
import { COUNTRIES, findCountry } from './countries';

/** Turns pasted or uploaded JSON into a Submission. Lenient on shape, strict on types. */

export const emptySubmission = (): Submission => ({
  company: { legalName: '', dba: '', country: '', address: '', contactEmail: '' },
  banking: { accountHolder: '', bankName: '', accountNumber: '', routingNumber: '', iban: '' },
  tax: { idType: '', idNumber: '' },
  documents: [],
});

export const newDocId = () => `doc-${Math.random().toString(36).slice(2, 9)}`;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** First non-empty value among several accepted key spellings. */
const pick = (o: Obj, ...keys: string[]) => keys.map((k) => str(o[k])).find(Boolean) ?? '';

export function toDocType(raw: string): DocType {
  const k = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (k.includes('W8BENE')) return 'W8BENE';
  if (k.includes('W8BEN')) return 'W8BEN';
  if (k.includes('W9')) return 'W9';
  if (k.includes('INCORPORATION') || k.includes('FORMATION')) return 'INCORPORATION';
  if (k.includes('BANK')) return 'BANK_LETTER';
  return 'UNKNOWN';
}

/** "UK VAT", "VAT (USt-IdNr)" and "BN/GST" all name an ID type we know. Unknown names pass through for stage 2 to judge. */
export function toTaxIdType(raw: string): string {
  const words = raw.toUpperCase().split(/[^A-Z]+/);
  const known = COUNTRIES.flatMap((c) => c.taxIds.map((t) => t.type));
  return known.find((t) => words.includes(t)) ?? raw.toUpperCase();
}

/** Accepted names for each section of the JSON. */
const SECTIONS = {
  company: ['company', 'company_details', 'companyDetails'],
  banking: ['banking', 'banking_info', 'bankingInfo'],
  tax: ['tax', 'tax_registration', 'taxRegistration'],
  documents: ['documents', 'compliance_documents', 'complianceDocuments'],
};

export function parseSubmission(json: string): Submission {
  let data: unknown;
  try { data = JSON.parse(json); } catch (e) { throw new Error(`This is not valid JSON. ${(e as Error).message}`); }
  if (!isObj(data)) throw new Error('The JSON must be a single object with company, banking, tax and documents.');
  const input = data;
  if (!Object.values(SECTIONS).flat().some((k) => k in input)) {
    throw new Error('None of the expected sections were found. Use company, banking, tax and documents.');
  }
  const find = (k: keyof typeof SECTIONS) => SECTIONS[k].map((name) => input[name]).find((v) => v !== undefined);
  const section = (k: keyof typeof SECTIONS): Obj => { const v = find(k); return isObj(v) ? v : {}; };
  const [c, b, t] = [section('company'), section('banking'), section('tax')];
  const country = pick(c, 'country', 'country_code', 'countryCode');
  return {
    company: {
      legalName: pick(c, 'legalName', 'legal_name', 'name'), dba: pick(c, 'dba', 'dba_name', 'tradingName'),
      country: findCountry(country)?.code ?? country, address: pick(c, 'address'), contactEmail: pick(c, 'contactEmail', 'contact_email', 'email'),
    },
    banking: {
      accountHolder: pick(b, 'accountHolder', 'account_holder', 'account_holder_name', 'accountHolderName'), bankName: pick(b, 'bankName', 'bank_name'),
      accountNumber: pick(b, 'accountNumber', 'account_number'), routingNumber: pick(b, 'routingNumber', 'routing_number', 'sortCode', 'ifsc'), iban: pick(b, 'iban', 'IBAN'),
    },
    tax: { idType: toTaxIdType(pick(t, 'idType', 'id_type', 'tax_id_type', 'type')), idNumber: pick(t, 'idNumber', 'id_number', 'tax_id_number', 'number', 'taxId') },
    documents: ((v) => (Array.isArray(v) ? v : []))(find('documents')).filter(isObj).map(toDocument),
  };
}

function toDocument(d: Obj, i: number): VendorDocument {
  const nested = isObj(d.fields) ? d.fields : d;
  const keys: Record<keyof DocFields, string[]> = {
    entityName: ['entityName', 'entity_name_on_doc', 'entity_name'], taxId: ['taxId', 'tax_id'], accountNumber: ['accountNumber', 'account_number'],
    issueDate: ['issueDate', 'issue_date'], expiryDate: ['expiryDate', 'expiry_date'],
  };
  // A "verified" flag in the file is ignored on purpose: a vendor cannot vouch for itself.
  const fields = Object.fromEntries(Object.entries(keys).map(([k, names]) => [k, pick(nested, ...names)]).filter(([, v]) => v)) as DocFields;
  const label = pick(d, 'type', 'doc_type', 'declaredType');
  const declaredType = toDocType(label);
  const base = { id: newDocId(), fileName: pick(d, 'fileName', 'file_name', 'name') || `document-${i + 1}`, declaredType, ...(declaredType === 'UNKNOWN' && label ? { declaredLabel: label } : {}) };
  // `text` is the raw content of a document; it goes through the same reader as a PDF.
  return typeof d.text === 'string' ? { ...base, text: d.text } : { ...base, fields };
}

/** Editable JSON for the paste box. */
export const toJson = (s: Submission) =>
  JSON.stringify({ ...s, documents: s.documents.map(({ declaredType, declaredLabel, fileName, fields, text }) => ({ type: declaredLabel ?? declaredType, fileName, ...(text !== undefined ? { text } : fields) })) }, null, 2);
