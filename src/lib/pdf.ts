import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
// @ts-expect-error The worker module ships without type declarations.
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

// Run pdf.js on the main thread: no separate worker file to host, and these PDFs are small.
(globalThis as Record<string, unknown>).pdfjsWorker = pdfWorker;

/** Text of the first pages, line by line, including values typed into fillable fields. */
export async function extractPdfText(data: Uint8Array): Promise<string> {
  const task = pdfjs.getDocument({ data, useSystemFonts: true, verbosity: 0 });
  const pdf = await task.promise;
  const parts: string[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 6); n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    // Group fragments by baseline so "Label:" and its value stay on one line.
    const lines = new Map<number, { x: number; s: string }[]>();
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 3);
      const line = lines.get(y) ?? [];
      line.push({ x: item.transform[4], s: item.str });
      lines.set(y, line);
    }
    for (const [, line] of [...lines].sort((a, b) => b[0] - a[0])) parts.push(line.sort((a, b) => a.x - b.x).map((f) => f.s.trim()).join(' '));
    for (const a of await page.getAnnotations()) if (typeof a.fieldValue === 'string' && a.fieldValue.trim()) parts.push(a.fieldValue.trim());
  }
  await task.destroy();
  return parts.join('\n').slice(0, 20_000);
}
