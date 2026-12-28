import { extractPdfText } from './pdf';

// The sample PDFs are embedded in the build, so presets work offline.
const files = import.meta.glob('../../samples/*.pdf', { query: '?inline', import: 'default', eager: true }) as Record<string, string>;

export function readSamplePdf(name: string): Promise<string> {
  const base64 = files[`../../samples/${name}.pdf`].split(',')[1];
  return extractPdfText(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
}
