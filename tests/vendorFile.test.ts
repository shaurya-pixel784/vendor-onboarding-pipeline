import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PRESETS, loadPreset } from '../src/data/presets';
import { buildSeedRuns } from '../src/data/seed';
import { extractPdfText } from '../src/lib/pdf';
import { runPipeline } from '../src/engine/pipeline';
import { vendorFile } from '../src/ui/vendorFile';

// The vendor file finds checks by label, so this fails if a label is renamed in the engine.
it('gives every submitted fact a verdict once a run is finished', async () => {
  const activeVendors = (await buildSeedRuns()).filter((r) => r.decision!.status === 'APPROVED');
  const worst: Record<string, string[]> = {};
  for (const p of PRESETS) {
    const s = await loadPreset(p, async (n) => extractPdfText(new Uint8Array(readFileSync(`samples/${n}.pdf`))));
    const rows = vendorFile(await runPipeline(s, { activeVendors, now: new Date('2026-12-28T10:00:00Z') }));
    for (const r of rows) expect(r.verdict, `${p.id}: ${r.label}`).toBeTruthy();
    worst[p.id] = rows.filter((r) => r.verdict !== 'pass').map((r) => `${r.label} ${r.verdict}`);
  }
  expect(worst).toEqual({
    happy: [], mismatch: ['Account holder reject', 'Bank Verification Letter reject'], taxid: ['EIN pending'],
    documents: ['Form W-8BEN pending', 'Certificate of Incorporation pending'], duplicate: ['Account reject'],
  });
});
