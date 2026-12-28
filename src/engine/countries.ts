/**
 * Country rule packs: which tax IDs a country issues, how they look, and the arithmetic
 * that a genuine number must satisfy. To support a new country, add one entry here.
 */

export interface TaxIdRule {
  type: string;
  /** Tested against the ID as typed (trimmed, upper case). */
  pattern: RegExp;
  format: string;
  example: string;
  /** Returns a problem if the number cannot have been issued, otherwise null. */
  verify?: (id: string) => string | null;
  verifyLabel?: string;
}

export interface CountryPack {
  code: string;
  name: string;
  aliases: string[];
  taxIds: TaxIdRule[];
  bank: {
    scheme: 'iban' | 'local';
    routingLabel: string;
    routingPattern: RegExp;
    routingFormat: string;
    /** GB vendors may give sort code + account number instead of an IBAN. */
    localAllowed?: boolean;
  };
}

const digits = (s: string) => s.replace(/\D/g, '');
const weighted = (s: string, weights: number[]) => weights.reduce((sum, w, i) => sum + w * Number(s[i]), 0);

export function luhn(s: string): boolean {
  let sum = 0;
  [...s].reverse().forEach((c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); sum += d > 9 ? d - 9 : d; });
  return sum % 10 === 0;
}

// --- Verification arithmetic, one function per ID -------------------------------------

/** Two-digit EIN prefixes the IRS has never assigned. */
const UNASSIGNED_EIN = ['00', '07', '08', '09', '17', '18', '19', '28', '29', '49', '69', '70', '78', '79', '89', '96', '97'];
const ein = (id: string) => UNASSIGNED_EIN.includes(id.slice(0, 2)) ? `The IRS does not issue EINs starting with ${id.slice(0, 2)}.` : null;
const ssn = (id: string) => /^(000|666|9)/.test(id) || id.slice(4, 6) === '00' ? 'This SSN is in a range that is never issued.' : null;

function gbVat(id: string) {
  const d = digits(id);
  const total = weighted(d, [8, 7, 6, 5, 4, 3, 2]) + Number(d.slice(7));
  return total % 97 === 0 || (total + 55) % 97 === 0 ? null : 'The last two digits fail the HMRC modulus-97 check.';
}
function gbUtr(id: string) {
  const d = digits(id);
  const expected = '21987654321'[weighted(d.slice(1), [6, 7, 8, 9, 10, 5, 4, 3, 2]) % 11];
  return d[0] === expected ? null : 'The first digit fails the HMRC modulus-11 check.';
}
function deVat(id: string) {
  const d = digits(id);
  let p = 10;
  for (let i = 0; i < 8; i++) { const s = (Number(d[i]) + p) % 10 || 10; p = (2 * s) % 11; }
  return (11 - p) % 10 === Number(d[8]) ? null : 'The last digit fails the ISO 7064 check used for German VAT IDs.';
}
function frVat(id: string) {
  const c = id.replace(/\s/g, '');
  const siren = c.slice(4);
  if (!luhn(siren)) return 'The SIREN part (last 9 digits) fails its check digit.';
  const key = c.slice(2, 4);
  return !/^\d\d$/.test(key) || (12 + 3 * (Number(siren) % 97)) % 97 === Number(key) ? null : 'The two-digit key does not match the SIREN.';
}
function gstin(id: string) {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) { const v = alphabet.indexOf(id[i]) * (i % 2 ? 2 : 1); sum += Math.floor(v / 36) + (v % 36); }
  return alphabet[(36 - (sum % 36)) % 36] === id[14] ? null : 'The 15th character fails the GSTIN check.';
}
const caBn = (id: string) => luhn(digits(id).slice(0, 9)) ? null : 'The first 9 digits fail the CRA check digit.';
function abn(id: string) {
  const d = digits(id);
  return (weighted(d, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]) - 10) % 89 === 0 ? null : 'The number fails the ABN modulus-89 check.';
}

// --- The packs -------------------------------------------------------------------------

export const COUNTRIES: CountryPack[] = [
  {
    code: 'US', name: 'United States', aliases: ['usa', 'united states of america'],
    taxIds: [
      { type: 'EIN', pattern: /^\d{2}-?\d{7}$/, format: '9 digits written XX-XXXXXXX', example: '82-4417096', verify: ein, verifyLabel: 'prefix assigned by the IRS' },
      { type: 'SSN', pattern: /^\d{3}-\d{2}-\d{4}$/, format: '9 digits written XXX-XX-XXXX (sole proprietors only)', example: '512-84-7306', verify: ssn, verifyLabel: 'range issued by the SSA' },
    ],
    bank: { scheme: 'local', routingLabel: 'ABA routing number', routingPattern: /^\d{9}$/, routingFormat: '9 digits' },
  },
  {
    code: 'GB', name: 'United Kingdom', aliases: ['uk', 'great britain', 'england', 'scotland', 'wales'],
    taxIds: [
      { type: 'VAT', pattern: /^(GB)? ?\d{3} ?\d{4} ?\d{2}$/, format: 'GB followed by 9 digits', example: 'GB 418 2736 48', verify: gbVat, verifyLabel: 'HMRC modulus-97 check' },
      { type: 'UTR', pattern: /^\d{5} ?\d{5}$/, format: '10 digits', example: '88291 37405', verify: gbUtr, verifyLabel: 'HMRC modulus-11 check' },
    ],
    bank: { scheme: 'iban', localAllowed: true, routingLabel: 'sort code', routingPattern: /^\d{6}$/, routingFormat: '6 digits' },
  },
  {
    code: 'DE', name: 'Germany', aliases: ['deutschland'],
    taxIds: [{ type: 'VAT', pattern: /^DE ?\d{9}$/, format: 'DE followed by 9 digits (USt-IdNr.)', example: 'DE 123456788', verify: deVat, verifyLabel: 'ISO 7064 check digit' }],
    bank: { scheme: 'iban', routingLabel: 'BIC', routingPattern: /^[A-Z0-9]{8,11}$/, routingFormat: '8 or 11 characters' },
  },
  {
    code: 'FR', name: 'France', aliases: [],
    taxIds: [{ type: 'VAT', pattern: /^FR ?[0-9A-HJ-NP-Z]{2} ?\d{3} ?\d{3} ?\d{3}$/, format: 'FR, a 2-character key, then the 9-digit SIREN', example: 'FR 40 303 265 045', verify: frVat, verifyLabel: 'SIREN and key check' }],
    bank: { scheme: 'iban', routingLabel: 'BIC', routingPattern: /^[A-Z0-9]{8,11}$/, routingFormat: '8 or 11 characters' },
  },
  {
    code: 'IN', name: 'India', aliases: ['bharat'],
    taxIds: [
      { type: 'GSTIN', pattern: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, format: '15 characters: state code, PAN, entity number, Z, check character', example: '27AAPFU0939F1ZV', verify: gstin, verifyLabel: 'GSTIN check character' },
      { type: 'PAN', pattern: /^[A-Z]{5}\d{4}[A-Z]$/, format: '5 letters, 4 digits, 1 letter', example: 'AAPFU0939F' },
    ],
    bank: { scheme: 'local', routingLabel: 'IFSC', routingPattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, routingFormat: '4 letters, a zero, then 6 characters' },
  },
  {
    code: 'CA', name: 'Canada', aliases: [],
    taxIds: [{ type: 'BN', pattern: /^\d{9}( ?RT ?\d{4})?$/, format: '9 digits, optionally followed by RT and 4 digits', example: '123456782 RT0001', verify: caBn, verifyLabel: 'CRA check digit' }],
    bank: { scheme: 'local', routingLabel: 'transit and institution number', routingPattern: /^\d{8,9}$/, routingFormat: '8 or 9 digits' },
  },
  {
    code: 'AU', name: 'Australia', aliases: [],
    taxIds: [{ type: 'ABN', pattern: /^\d{2} ?\d{3} ?\d{3} ?\d{3}$/, format: '11 digits', example: '51 824 753 556', verify: abn, verifyLabel: 'ABN modulus-89 check' }],
    bank: { scheme: 'local', routingLabel: 'BSB', routingPattern: /^\d{6}$/, routingFormat: '6 digits' },
  },
  {
    code: 'SG', name: 'Singapore', aliases: [],
    taxIds: [{ type: 'UEN', pattern: /^(\d{8}[A-Z]|\d{9}[A-Z]|[TSR]\d{2}[A-Z]{2}\d{4}[A-Z])$/, format: '9 or 10 characters ending in a letter', example: '201812345K' }],
    bank: { scheme: 'local', routingLabel: 'bank and branch code', routingPattern: /^\d{4,7}$/, routingFormat: '4 to 7 digits' },
  },
];

export function findCountry(input: string): CountryPack | undefined {
  const q = input.trim().toLowerCase();
  return COUNTRIES.find((c) => c.code.toLowerCase() === q || c.name.toLowerCase() === q || c.aliases.includes(q));
}
export const countryName = (input: string) => findCountry(input)?.name ?? (input || 'Not provided');

/** Upper case, single spaces. Hyphens stay: they are what makes an EIN look like an EIN. */
export const tidyId = (raw: string) => raw.trim().toUpperCase().replace(/[\s.]+/g, ' ');

/** Comparison form of a tax ID: "GB 123..." and "123..." are the same number. */
export const taxKey = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(GB|DE|FR)(?=\w{9})/, '');

/** Repeated or counting digits, e.g. 000000000 or 123456789: typed to get past a form. */
export function isPlaceholder(id: string): boolean {
  const d = digits(id);
  return d.length >= 8 && (/^(\d)\1+$/.test(d) || '01234567890'.includes(d) || '09876543210'.includes(d));
}

/** Which other country's format does this ID have? Explains most wrong-ID submissions. */
export function recogniseElsewhere(id: string, exceptCountry: string): string | undefined {
  for (const c of COUNTRIES) {
    if (c.code === exceptCountry) continue;
    const rule = c.taxIds.find((t) => t.pattern.test(id));
    if (rule) return `${c.name} ${rule.type}`;
  }
  return undefined;
}
