// Generates the fictional PDFs in samples/. Run: npm run samples
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const W9 = (name, address, tin, signed) => ['Form W-9', 'Request for Taxpayer Identification Number and Certification', [
  ['Legal name', name], ['Address', address], ['Taxpayer Identification Number', tin], ['Date signed', signed]],
  'Under penalties of perjury, the signer certifies that the number shown is the correct taxpayer identification number.'];
const W8 = (form, name, country, tin, signed) => [`Form ${form}`, 'Certificate of Foreign Status of Beneficial Owner', [
  ['Name of organization', name], ['Country of incorporation', country], ['Foreign tax identifying number', tin], ['Date signed', signed]],
  'The signer certifies that the beneficial owner is not a US person.'];
const CERT = (name, registry, number, issued, expires) => ['Certificate of Incorporation', registry, [
  ['Company name', name], ['Registration number', number], ['Issue date', issued], ...(expires ? [['Valid until', expires]] : [])],
  'This certifies that the company named above is registered and in good standing on the date of issue.'];
const BANK = (bank, holder, account, routing, issued, label = 'Account number') => ['Bank Verification Letter', bank, [
  ['Account holder', holder], [label, account], ['Routing', routing], ['Account status', 'Active'], ['Issue date', issued]],
  'We confirm that the account described above is held at this bank by the account holder named.'];

const DOCS = {
  'brightwater-w9': W9('Brightwater Analytics LLC', '1840 Barton Creek Road, Austin, TX 78746', '82-4417096', '12 May 2026'),
  'brightwater-incorporation': CERT('Brightwater Analytics LLC', 'Business Registry, State of Texas (sample)', 'TX-0804417', '3 February 2026', '3 February 2031'),
  'brightwater-bank-letter': BANK('First Meridian Bank', 'Brightwater Analytics LLC', '4471028836', '111904723', '18 May 2026'),

  'apex-w9': W9('Apex Logistics LLC', '2200 Commerce Street, Dallas, TX 75201', '47-2816390', '6 April 2026'),
  'apex-incorporation': CERT('Apex Logistics LLC', 'Business Registry, State of Texas (sample)', 'TX-0771926', '14 January 2026', '14 January 2031'),
  'apex-bank-letter': BANK('Lakeshore National Bank', 'Apex Global Holdings', '8820461957', '121038676', '9 April 2026'),

  'thornbury-w8bene': W8('W-8BEN-E', 'Thornbury Precision Engineering Ltd', 'United Kingdom', '35-7719042', '21 April 2026'),
  'thornbury-incorporation': CERT('Thornbury Precision Engineering Limited', 'Registrar of Companies (sample)', '09417733', '11 March 2026'),
  'thornbury-bank-letter': BANK('Tamar Bank', 'Thornbury Precision Engineering Ltd', 'GB22 TBKX 4012 7648 2103 95', '401276', '22 April 2026', 'IBAN'),

  'cascadia-w8ben': W8('W-8BEN', 'Cascadia Packaging Supply Inc', 'United States', '91-5520384', '2 March 2026'),
  'cascadia-incorporation-expired': CERT('Cascadia Packaging Supply Inc', 'Business Registry, State of Washington (sample)', 'WA-6033817', '30 June 2020', '30 June 2025'),
  'cascadia-bank-letter': BANK('Puget Commercial Bank', 'Cascadia Packaging Supply Inc', '3096617742', '043109256', '4 March 2026'),

  'summit-ridge-w9': W9('Summit Ridge Consulting LLC', '77 Larimer Square, Denver, CO 80202', '84-3390571', '10 June 2026'),
  'summit-ridge-incorporation': CERT('Summit Ridge Consulting LLC', 'Business Registry, State of Colorado (sample)', 'CO-2026114', '1 June 2026', '1 June 2031'),
  'summit-ridge-bank-letter': BANK('Eastgate Savings Bank', 'Summit Ridge Consulting LLC', '6650193408', '061205831', '11 June 2026'),
};

for (const [name, [title, subtitle, rows, footer]] of Object.entries(DOCS)) {
  const pdf = await PDFDocument.create();
  pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
  const [regular, bold] = [await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold)];
  const page = pdf.addPage([595, 842]);
  const ink = rgb(0.1, 0.14, 0.2);
  page.drawText(title, { x: 60, y: 750, size: 24, font: bold, color: ink });
  page.drawText(subtitle, { x: 60, y: 726, size: 12, font: regular, color: ink });
  page.drawLine({ start: { x: 60, y: 708 }, end: { x: 535, y: 708 }, thickness: 1, color: ink });
  rows.forEach(([k, v], i) => {
    page.drawText(`${k}:`, { x: 60, y: 670 - i * 34, size: 11, font: bold, color: ink });
    page.drawText(v, { x: 270, y: 670 - i * 34, size: 11, font: regular, color: ink });
  });
  page.drawText(footer, { x: 60, y: 440, size: 10, font: regular, color: ink, maxWidth: 470, lineHeight: 14 });
  page.drawText('SAMPLE - fictional document for a software demo. Not an official form.', { x: 60, y: 60, size: 9, font: regular, color: rgb(0.6, 0.1, 0.1) });
  writeFileSync(fileURLToPath(new URL(`../samples/${name}.pdf`, import.meta.url)), await pdf.save());
}
console.log(`Wrote ${Object.keys(DOCS).length} sample PDFs`);
