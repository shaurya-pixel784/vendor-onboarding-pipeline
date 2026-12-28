import type { DocType, Run, Submission } from '../engine/types';
import { runPipeline } from '../engine/pipeline';

/**
 * Sample history, so duplicate screening has approved vendors to compare against.
 * These records go through the real pipeline; nothing about their result is hard-coded.
 */
type Seed = { id: string; at: string; s: Omit<Submission, 'documents'>; docs: DocType[] };

const SEEDS: Seed[] = [
  {
    id: 'VO-260914-HF01', at: '2026-09-14T09:12:00Z', docs: ['W9', 'INCORPORATION', 'BANK_LETTER'],
    s: {
      company: { legalName: 'Harborline Freight Services Inc', dba: 'Harborline', country: 'US', address: '310 Dockside Way, Savannah, GA 31401', contactEmail: 'ar@harborline-freight.example' },
      banking: { accountHolder: 'Harborline Freight Services Inc', bankName: 'Eastgate Savings Bank', accountNumber: '6650193408', routingNumber: '061205831', iban: '' },
      tax: { idType: 'EIN', idNumber: '58-2209417' },
    },
  },
  {
    id: 'VO-261002-RW02', at: '2026-10-02T14:40:00Z', docs: ['W8BENE', 'INCORPORATION', 'BANK_LETTER'],
    s: {
      company: { legalName: 'Rheinwerk Bauteile GmbH', dba: '', country: 'DE', address: 'Industriestrasse 41, 40223 Düsseldorf', contactEmail: 'buchhaltung@rheinwerk-bauteile.example' },
      banking: { accountHolder: 'Rheinwerk Bauteile GmbH', bankName: 'Niederrhein Bank', accountNumber: '', routingNumber: '', iban: 'DE81500907008841207315' },
      tax: { idType: 'VAT', idNumber: 'DE284719353' },
    },
  },
  {
    id: 'VO-261119-PC03', at: '2026-11-19T11:05:00Z', docs: ['W9', 'BANK_LETTER'],
    s: {
      company: { legalName: 'Prairie Creek Catering LLC', dba: '', country: 'US', address: '88 Mill Street, Omaha, NE 68102', contactEmail: 'office@prairiecreek.example' },
      banking: { accountHolder: 'Prairie Creek Catering LLC', bankName: 'Platte Valley Bank', accountNumber: '7712094455', routingNumber: '052907410', iban: '' },
      tax: { idType: 'EIN', idNumber: '47-5038162' },
    },
  },
];

export async function buildSeedRuns(): Promise<Run[]> {
  const runs: Run[] = [];
  for (const { id, at, s, docs } of SEEDS) {
    const documents = docs.map((type, i) => ({
      id: `${id}-${i}`, declaredType: type, fileName: `${type.toLowerCase().replace('_', '-')}.pdf`,
      fields: {
        entityName: s.company.legalName,
        ...(type === 'BANK_LETTER' ? { accountNumber: s.banking.iban || s.banking.accountNumber } : type === 'INCORPORATION' ? { expiryDate: '2031-06-30' } : { taxId: s.tax.idNumber }),
      },
    }));
    const activeVendors = runs.filter((r) => r.decision?.status === 'APPROVED');
    runs.push({ ...(await runPipeline({ ...s, documents }, { id, now: new Date(at), activeVendors })), sample: true });
  }
  return runs.reverse();
}
