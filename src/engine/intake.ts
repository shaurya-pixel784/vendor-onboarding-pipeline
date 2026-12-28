import type { DocFields, DocType, Submission, VendorDocument } from './types';
import { findCountry } from './countries';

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

export function parseSubmission(json: string): Submission {
  let data: unknown;
  try { data = JSON.parse(json); } catch (e) { throw new Error(`This is not valid JSON. ${(e as Error).message}`); }
  if (!isObj(data)) throw new Error('The JSON must be a single object with company, banking, tax and documents.');
  if (!['company', 'banking', 'tax', 'documents'].some((k) => k in data)) {
    throw new Error('None of the expected sections were found. Use company, banking, tax and documents.');
  }
  const section = (k: string): Obj => (isObj((data as Obj)[k]) ? ((data as Obj)[k] as Obj) : {});
  const [c, b, t] = [section('company'), section('banking'), section('tax')];
  const country = pick(c, 'country', 'countryCode');
  return {
    company: {
      legalName: pick(c, 'legalName', 'legal_name', 'name'), dba: pick(c, 'dba', 'tradingName'),
      country: findCountry(country)?.code ?? country, address: pick(c, 'address'), contactEmail: pick(c, 'contactEmail', 'contact_email', 'email'),
    },
    banking: {
      accountHolder: pick(b, 'accountHolder', 'account_holder', 'accountHolderName'), bankName: pick(b, 'bankName', 'bank_name'),
      accountNumber: pick(b, 'accountNumber', 'account_number'), routingNumber: pick(b, 'routingNumber', 'routing_number', 'sortCode', 'ifsc'), iban: pick(b, 'iban', 'IBAN'),
    },
    tax: { idType: pick(t, 'idType', 'id_type', 'type').toUpperCase(), idNumber: pick(t, 'idNumber', 'id_number', 'number', 'taxId') },
    documents: (Array.isArray(data.documents) ? data.documents : []).filter(isObj).map(toDocument),
  };
}

function toDocument(d: Obj, i: number): VendorDocument {
  const nested = isObj(d.fields) ? d.fields : d;
  const keys: (keyof DocFields)[] = ['entityName', 'taxId', 'accountNumber', 'issueDate', 'expiryDate'];
  const fields = Object.fromEntries(keys.map((k) => [k, str(nested[k])]).filter(([, v]) => v)) as DocFields;
  const base = { id: newDocId(), fileName: pick(d, 'fileName', 'file_name', 'name') || `document-${i + 1}`, declaredType: toDocType(pick(d, 'type', 'declaredType')) };
  // `text` is the raw content of a document; it goes through the same reader as a PDF.
  return typeof d.text === 'string' ? { ...base, text: d.text } : { ...base, fields };
}

/** Editable JSON for the paste box. */
export const toJson = (s: Submission) =>
  JSON.stringify({ ...s, documents: s.documents.map(({ declaredType, fileName, fields, text }) => ({ type: declaredType, fileName, ...(text !== undefined ? { text } : fields) })) }, null, 2);
