import { useEffect, useRef, useState } from 'react';
import { PROVIDERS, createLlm, type LlmSettings } from '../engine/llm';

export function SettingsDialog({ value, onSave, onClose }: { value?: LlmSettings; onSave: (s?: LlmSettings) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [s, setS] = useState<LlmSettings>(value ?? { provider: 'gemini', baseUrl: PROVIDERS.gemini.baseUrl, model: PROVIDERS.gemini.model, apiKey: '' });
  const [status, setStatus] = useState('');
  useEffect(() => { ref.current!.showModal(); }, []);
  const client = createLlm(s);
  const provider = PROVIDERS[s.provider];

  async function test() {
    setStatus('Testing the connection');
    try { await client!.completeJson('Reply with JSON only.', 'Return {"ok": true}'); setStatus('Connected. The model answered.'); }
    catch (e) { setStatus(`Not connected: ${(e as Error).message}.`); }
  }

  return (
    <dialog ref={ref} onClose={onClose}>
      <h2>AI assist</h2>
      <p>Optional. A language model can read documents with unusual layouts and word the vendor email. It never makes the decision. Without a key, built-in rules and templates do the whole job.</p>
      <label className="field"><span>Provider</span>
        <select value={s.provider} onChange={(e) => { const p = PROVIDERS[e.target.value]; setS({ provider: e.target.value, baseUrl: p.baseUrl, model: p.model, apiKey: '' }); setStatus(''); }}>
          {Object.entries(PROVIDERS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>
      </label>
      {s.provider === 'custom' && <label className="field"><span>Base URL</span><input value={s.baseUrl} placeholder="https://host/v1" onChange={(e) => setS({ ...s, baseUrl: e.target.value })} /></label>}
      <label className="field"><span>Model</span><input value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} /></label>
      <label className="field"><span>API key</span><input type="password" autoComplete="off" value={s.apiKey} onChange={(e) => setS({ ...s, apiKey: e.target.value })} /></label>
      <p className="hint">{provider.keyUrl && <><a href={provider.keyUrl} target="_blank" rel="noreferrer">Get a {provider.label} key</a>. </>}The key stays in this browser tab and is forgotten when you close it. With AI assist on, document text and the company name are sent to the provider.</p>
      <p role="status">{status}</p>
      <div className="row end">
        {value && <button className="btn" onClick={() => { onSave(undefined); ref.current!.close(); }}>Turn off</button>}
        <button className="btn" disabled={!client} onClick={test}>Test connection</button>
        <button className="btn primary" onClick={() => { onSave(client ? s : undefined); ref.current!.close(); }}>{client ? 'Save' : 'Close'}</button>
      </div>
    </dialog>
  );
}
