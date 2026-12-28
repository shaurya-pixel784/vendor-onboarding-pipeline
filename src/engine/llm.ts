import type { LlmClient } from './types';

/**
 * Optional LLM. One adapter covers every provider with an OpenAI-compatible endpoint.
 * It is used in two places only: reading fields the label rules missed (stage 4) and
 * wording the vendor email (stage 6). It never sees or influences the decision.
 */
export interface LlmSettings { provider: string; baseUrl: string; model: string; apiKey: string }

export const PROVIDERS: Record<string, { label: string; baseUrl: string; model: string; keyUrl?: string }> = {
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', keyUrl: 'https://openrouter.ai/keys' },
  custom: { label: 'Other (OpenAI-compatible)', baseUrl: '', model: '' },
};

const TIMEOUT_MS = 15_000;

export function createLlm(s: LlmSettings | undefined): LlmClient | undefined {
  if (!s?.apiKey.trim() || !s.baseUrl.trim() || !s.model.trim()) return undefined;
  return {
    label: s.model,
    async completeJson(system, user) {
      let res: Response;
      try {
        res = await fetch(`${s.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey.trim()}` },
          body: JSON.stringify({ model: s.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        });
      } catch (e) {
        throw new Error((e as Error).name === 'TimeoutError' ? 'the provider took too long to answer' : 'the provider could not be reached');
      }
      if (!res.ok) throw new Error(res.status === 401 || res.status === 403 || res.status === 400 ? `the provider refused the request (HTTP ${res.status}); check the key and model` : `the provider returned HTTP ${res.status}`);
      const text: unknown = (await res.json())?.choices?.[0]?.message?.content;
      const json = typeof text === 'string' ? text.match(/\{[\s\S]*\}/)?.[0] : undefined;
      if (!json) throw new Error('the provider did not return JSON');
      try { return JSON.parse(json); } catch { throw new Error('the provider returned malformed JSON'); }
    },
  };
}
