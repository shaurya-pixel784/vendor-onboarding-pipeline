import type { DocType, Submission } from '../engine/types';
import { newDocId } from '../engine/intake';

/** Demo scenarios. Their attachments are real PDFs from samples/, parsed live on every run. */
export interface Preset {
  id: string;
  title: string;
  story: string;
  expected: 'APPROVED' | 'PENDING' | 'REJECTED';
  data: Omit<Submission, 'documents'>;
  files: [DocType, string][];
}

export const PRESETS: Preset[] = [
  {
    id: 'happy', title: 'Happy path', expected: 'APPROVED', story: 'Complete US vendor. EIN, bank and documents all agree.',
    data: {
      company: { legalName: 'Brightwater Analytics LLC', dba: '', country: 'US', address: '1840 Barton Creek Road, Austin, TX 78746', contactEmail: 'finance@brightwater-analytics.example' },
      banking: { accountHolder: 'Brightwater Analytics LLC', bankName: 'First Meridian Bank', accountNumber: '4471028836', routingNumber: '111904723', iban: '' },
      tax: { idType: 'EIN', idNumber: '82-4417096' },
    },
    files: [['W9', 'brightwater-w9'], ['INCORPORATION', 'brightwater-incorporation'], ['BANK_LETTER', 'brightwater-bank-letter']],
  },
  {
    id: 'mismatch', title: 'Name mismatch', expected: 'REJECTED', story: 'Apex Logistics LLC asks to be paid into an Apex Global Holdings account.',
    data: {
      company: { legalName: 'Apex Logistics LLC', dba: '', country: 'US', address: '2200 Commerce Street, Dallas, TX 75201', contactEmail: 'billing@apexlogistics.example' },
      banking: { accountHolder: 'Apex Global Holdings', bankName: 'Lakeshore National Bank', accountNumber: '8820461957', routingNumber: '121038676', iban: '' },
      tax: { idType: 'EIN', idNumber: '47-2816390' },
    },
    files: [['W9', 'apex-w9'], ['INCORPORATION', 'apex-incorporation'], ['BANK_LETTER', 'apex-bank-letter']],
  },
  {
    id: 'taxid', title: 'Wrong-country tax ID', expected: 'PENDING', story: 'UK company submits a US-style EIN instead of a UK VAT number.',
    data: {
      company: { legalName: 'Thornbury Precision Engineering Ltd', dba: '', country: 'GB', address: '14 Foundry Lane, Bristol BS1 6QH', contactEmail: 'accounts@thornbury-precision.example' },
      banking: { accountHolder: 'Thornbury Precision Engineering Limited', bankName: 'Tamar Bank', accountNumber: '', routingNumber: '', iban: 'GB22 TBKX 4012 7648 2103 95' },
      tax: { idType: 'EIN', idNumber: '35-7719042' },
    },
    files: [['W8BENE', 'thornbury-w8bene'], ['INCORPORATION', 'thornbury-incorporation'], ['BANK_LETTER', 'thornbury-bank-letter']],
  },
  {
    id: 'documents', title: 'Expired and wrong documents', expected: 'PENDING', story: 'The form is perfect, but the certificate has expired and a US vendor sent a W-8BEN.',
    data: {
      company: { legalName: 'Cascadia Packaging Supply Inc', dba: 'Cascadia Packaging', country: 'US', address: '509 Harbor Avenue SW, Seattle, WA 98126', contactEmail: 'ap@cascadia-packaging.example' },
      banking: { accountHolder: 'Cascadia Packaging Supply, Inc.', bankName: 'Puget Commercial Bank', accountNumber: '3096617742', routingNumber: '043109256', iban: '' },
      tax: { idType: 'EIN', idNumber: '91-5520384' },
    },
    files: [['W8BEN', 'cascadia-w8ben'], ['INCORPORATION', 'cascadia-incorporation-expired'], ['BANK_LETTER', 'cascadia-bank-letter']],
  },
  {
    id: 'duplicate', title: 'Shared bank account', expected: 'REJECTED', story: 'A "new" vendor uses the bank account of Harborline Freight, already approved.',
    data: {
      company: { legalName: 'Summit Ridge Consulting LLC', dba: '', country: 'US', address: '77 Larimer Square, Denver, CO 80202', contactEmail: 'hello@summitridge.example' },
      banking: { accountHolder: 'Summit Ridge Consulting LLC', bankName: 'Eastgate Savings Bank', accountNumber: '6650193408', routingNumber: '061205831', iban: '' },
      tax: { idType: 'EIN', idNumber: '84-3390571' },
    },
    files: [['W9', 'summit-ridge-w9'], ['INCORPORATION', 'summit-ridge-incorporation'], ['BANK_LETTER', 'summit-ridge-bank-letter']],
  },
];

/** Builds the submission, reading each PDF with the same extractor used for uploads. */
export async function loadPreset(preset: Preset, readPdf: (name: string) => Promise<string>): Promise<Submission> {
  const documents = await Promise.all(preset.files.map(async ([declaredType, name]) => ({
    id: newDocId(), declaredType, fileName: `${name}.pdf`, text: await readPdf(name),
  })));
  return { ...structuredClone(preset.data), documents };
}
