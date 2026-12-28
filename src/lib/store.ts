import type { Run } from '../engine/types';
import type { LlmSettings } from '../engine/llm';

/** Browser persistence. Run history survives a reload; the API key lasts for this tab only. */
const RUNS = 'vendor-onboarding.runs.v1';
const LLM = 'vendor-onboarding.llm.v1';
const MAX_RUNS = 300;

export function loadRuns(): Run[] | null {
  try { const v = JSON.parse(localStorage.getItem(RUNS) ?? 'null'); return Array.isArray(v) ? v : null; } catch { return null; }
}
/** Returns false when the browser refused to save (storage full or disabled). */
export function saveRuns(runs: Run[]): boolean {
  try { localStorage.setItem(RUNS, JSON.stringify(runs)); return true; } catch { return false; }
}
/** Keeps the newest runs, but never drops an approved vendor: screening depends on them. */
export const trim = (runs: Run[]) => runs.filter((r, i) => i < MAX_RUNS || r.decision?.status === 'APPROVED');

export function loadLlm(): LlmSettings | undefined {
  try { return JSON.parse(sessionStorage.getItem(LLM) ?? 'null') ?? undefined; } catch { return undefined; }
}
export function saveLlm(s: LlmSettings | undefined) {
  try { if (s) sessionStorage.setItem(LLM, JSON.stringify(s)); else sessionStorage.removeItem(LLM); } catch { /* the key still works until reload */ }
}
