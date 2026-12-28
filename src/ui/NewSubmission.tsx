import { useId, useRef, useState, type ReactNode } from 'react';
import type { DocFields, DocType, Submission, VendorDocument } from '../engine/types';
import { COUNTRIES, countryName, findCountry } from '../engine/countries';
import { DOC_LABEL, requiredDocuments } from '../engine/policy';
import { detectType } from '../engine/documents';
import { emptySubmission, newDocId, parseSubmission, toJson } from '../engine/intake';
import { PRESETS, loadPreset, type Preset } from '../data/presets';
import { extractPdfText } from '../lib/pdf';
import { readSamplePdf } from '../lib/samples';
import { checkCompleteness } from '../engine/stages/1-completeness';
import { Mark, STATUS_TEXT } from './bits';

interface Props {
  draft: Submission; setDraft: (s: Submission) => void; onRun: (s: Submission) => void; onBatch: (s: Submission[]) => Promise<void>; running: boolean;
  stepThrough: boolean; setStepThrough: (v: boolean) => void;
}

export function NewSubmission({ draft, setDraft, onRun, onBatch, running, stepThrough, setStepThrough }: Props) {
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const jsonFile = useRef<HTMLInputElement>(null);

  const attempt = async (work: () => Promise<void> | void) => {
    setError(''); setMessage('');
    try { await work(); } catch (e) { setError((e as Error).message); }
  };
  /** One file opens in the editor. Several run as a batch, but only if every file is readable. */
  const openFiles = (files: File[]) => attempt(async () => {
    if (files.length === 1) { setJson(await files[0].text()); return; }
    const parsed: Submission[] = [];
    for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) {
      try { parsed.push(parseSubmission(await f.text())); } catch (e) { throw new Error(`Nothing was run. Problem in ${f.name}: ${(e as Error).message}`); }
    }
    await onBatch(parsed);
  });
  const load = (p: Preset) => attempt(async () => {
    setDraft(await loadPreset(p, readSamplePdf)); setMode('form'); setMessage(`"${p.title}" is loaded in the form below. Edit anything, then run it.`);
  });

  return (
    <>
      <section aria-labelledby="demo-h">
        <div className="section-head">
          <h1 id="demo-h">Run a demo scenario</h1>
          <label className="switch"><input type="checkbox" checked={stepThrough} onChange={(e) => setStepThrough(e.target.checked)} /> Slow the run down so people can follow it</label>
        </div>
        <ul className="presets">
          {PRESETS.map((p) => (
            <li key={p.id} className={`preset edge-${p.expected.toLowerCase()}`}>
              <p className="expected"><Mark kind={p.expected} />Expect {STATUS_TEXT[p.expected].toLowerCase()}</p>
              <h2>{p.title}</h2>
              <p>{p.story}</p>
              <div className="row">
                <button className="btn primary" disabled={running} aria-label={`Run: ${p.title}`} onClick={() => attempt(async () => onRun(await loadPreset(p, readSamplePdf)))}>Run</button>
                <button className="btn" aria-label={`Load in form: ${p.title}`} onClick={() => load(p)}>Load in form</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="sub-h">
        <div className="section-head">
          <h2 id="sub-h">Vendor submission</h2>
          <div className="segmented" role="group" aria-label="Input method">
            <button aria-pressed={mode === 'form'} onClick={() => setMode('form')}>Form</button>
            <button aria-pressed={mode === 'json'} onClick={() => { setJson(toJson(draft)); setMode('json'); }}>Paste JSON</button>
          </div>
        </div>
        <div aria-live="polite">
          {error && <p className="notice bad">{error}</p>}
          {message && <p className="notice">{message}</p>}
        </div>

        {mode === 'json' ? (
          <>
            <label className="field"><span>Submission JSON</span>
              <textarea className="mono" rows={22} spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} />
            </label>
            <div className="row">
              <button className="btn primary" disabled={running} onClick={() => attempt(() => { const s = parseSubmission(json); setDraft(s); onRun(s); })}>Run verification</button>
              <button className="btn" onClick={() => attempt(() => { setDraft(parseSubmission(json)); setMode('form'); setMessage('The JSON is loaded in the form.'); })}>Load in form</button>
              <button className="btn" disabled={running} onClick={() => jsonFile.current!.click()}>Upload JSON files</button>
              <input ref={jsonFile} type="file" multiple accept=".json,application/json" hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void openFiles(files); }} />
            </div>
            <p className="hint mt-3">Choose one file to edit it here, or several to run them all and see the results on the dashboard.</p>
          </>
        ) : (
          <SubmissionForm draft={draft} setDraft={setDraft} onRun={() => onRun(draft)} running={running} onError={setError} />
        )}
      </section>
    </>
  );
}

function SubmissionForm({ draft, setDraft, onRun, running, onError }: { draft: Submission; setDraft: (s: Submission) => void; onRun: () => void; running: boolean; onError: (m: string) => void }) {
  const pack = findCountry(draft.company.country);
  const set = <S extends 'company' | 'banking' | 'tax'>(section: S, key: keyof Submission[S]) => (value: string) =>
    setDraft({ ...draft, [section]: { ...draft[section], [key]: value } });
  const taxRule = pack?.taxIds.find((t) => t.type === draft.tax.idType);
  // Offer every ID type, not only the right ones: catching a wrong choice is stage 2's job.
  const allTypes = [...new Set([...(pack?.taxIds ?? []), ...COUNTRIES.flatMap((c) => c.taxIds)].map((t) => t.type).concat(draft.tax.idType || []))];

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); onRun(); }}>
     <div className="form-main">
      <p className="hint">Gaps and mistakes are fine. The pipeline finds them and tells the vendor what to fix.</p>
      <fieldset><legend>Company</legend>
        <div className="grid">
          <Field label="Legal name" value={draft.company.legalName} onChange={set('company', 'legalName')} />
          <Field label="Trading name (DBA), optional" value={draft.company.dba} onChange={set('company', 'dba')} />
          <label className="field"><span>Country</span>
            <select value={draft.company.country} onChange={(e) => set('company', 'country')(e.target.value)}>
              <option value="">Select a country</option>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              {draft.company.country && !pack && <option value={draft.company.country}>{draft.company.country}</option>}
            </select>
          </label>
          <Field label="Contact email" type="email" value={draft.company.contactEmail} onChange={set('company', 'contactEmail')} />
          <Field label="Registered address" wide value={draft.company.address} onChange={set('company', 'address')} />
        </div>
      </fieldset>
      <fieldset><legend>Tax registration</legend>
        <div className="grid">
          <label className="field"><span>Tax ID type</span>
            <select value={draft.tax.idType} onChange={(e) => set('tax', 'idType')(e.target.value)}>
              <option value="">Select a type</option>
              {allTypes.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <Field label="Tax ID number" mono value={draft.tax.idNumber} onChange={set('tax', 'idNumber')}
            hint={taxRule ? `${taxRule.format}, e.g. ${taxRule.example}` : pack && `${pack.name} uses ${pack.taxIds.map((t) => t.type).join(' or ')}`} />
        </div>
      </fieldset>
      <fieldset><legend>Banking</legend>
        <div className="grid">
          <Field label="Account holder name" value={draft.banking.accountHolder} onChange={set('banking', 'accountHolder')} />
          <Field label="Bank name" value={draft.banking.bankName} onChange={set('banking', 'bankName')} />
          <Field label="Account number" mono value={draft.banking.accountNumber} onChange={set('banking', 'accountNumber')} />
          <Field label={pack ? `Routing (${pack.bank.routingLabel})` : 'Routing number'} mono value={draft.banking.routingNumber} onChange={set('banking', 'routingNumber')} />
          <Field label="IBAN" wide mono value={draft.banking.iban} onChange={set('banking', 'iban')} hint={pack && (pack.bank.scheme === 'iban' ? `Required for ${pack.name}${pack.bank.localAllowed ? ', unless you give account number and sort code' : ''}` : `Not needed for ${pack.name}`)} />
        </div>
      </fieldset>
      <Documents draft={draft} setDraft={setDraft} onError={onError} />
     </div>
     <Readiness draft={draft}>
        <button className="btn primary big" disabled={running}>{running ? 'A run is in progress' : 'Run verification'}</button>
        <button type="button" className="btn quiet" onClick={() => setDraft(emptySubmission())}>Clear form</button>
     </Readiness>
    </form>
  );
}

/** Live preview of stage 1, using the same rules the pipeline will apply. */
function Readiness({ draft, children }: { draft: Submission; children: ReactNode }) {
  const rows = checkCompleteness({ submission: draft, today: '', activeVendors: [] })
    .filter((c) => ['Company details', 'Tax registration', 'Bank details'].includes(c.label))
    .map((c) => ({ label: c.label, ok: c.outcome === 'pass', note: c.outcome === 'pass' ? 'Complete' : c.reason }));
  const missing = requiredDocuments(findCountry(draft.company.country)?.code ?? '').filter((r) => !draft.documents.some((d) => r.accepts.includes(d.declaredType)));
  rows.push({ label: 'Documents', ok: !missing.length, note: missing.length ? `Missing: ${missing.map((m) => m.slot.toLowerCase()).join(', ')}.` : 'Complete' });
  return (
    <aside className="ready" aria-label="Submission summary">
      <h3>Before you run</h3>
      <ul>{rows.map((r) => <li key={r.label}><Mark kind={r.ok ? 'pass' : 'skip'} /><div><b>{r.label}</b><small>{r.note}</small></div></li>)}</ul>
      {children}
    </aside>
  );
}

function Field({ label, value, onChange, hint, wide, mono, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; hint?: string; wide?: boolean; mono?: boolean; type?: string }) {
  const id = useId();
  return (
    <div className={`field${wide ? ' wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type={type} className={mono ? 'mono' : undefined} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-h` : undefined} autoComplete="off" />
      {hint && <small id={`${id}-h`}>{hint}</small>}
    </div>
  );
}

const MAX_FILE = 10 * 1024 * 1024;

function Documents({ draft, setDraft, onError }: { draft: Submission; setDraft: (s: Submission) => void; onError: (m: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  // Uploads finish later; append to the newest draft so edits made meanwhile survive.
  const latest = useRef(draft);
  latest.current = draft;
  const country = findCountry(draft.company.country)?.code ?? '';
  const required = requiredDocuments(country);
  const setDocs = (documents: VendorDocument[]) => setDraft({ ...latest.current, documents });
  const change = (id: string, patch: Partial<VendorDocument>) => setDocs(draft.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  async function upload(files: File[]) {
    onError(''); setReading(true);
    const added: VendorDocument[] = [];
    for (const f of files) {
      if (f.size > MAX_FILE) { onError(`"${f.name}" is larger than 10 MB and was not attached.`); continue; }
      let text = '', readError: string | undefined;
      try {
        if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') text = await extractPdfText(new Uint8Array(await f.arrayBuffer()));
        else if (/^text\//.test(f.type) || /\.txt$/i.test(f.name)) text = (await f.text()).slice(0, 20_000);
        else readError = 'Images cannot be read. A text-based PDF is needed.';
      } catch { readError = 'The file could not be opened. It may be damaged or password protected.'; }
      added.push({ id: newDocId(), fileName: f.name, declaredType: detectType(text), text, readError });
    }
    setDocs([...latest.current.documents, ...added]);
    setReading(false);
  }

  /** A simulated document starts out valid and consistent; edit it to create a problem. */
  function simulate() {
    const missing = required.find((r) => !draft.documents.some((d) => r.accepts.includes(d.declaredType)));
    const type = (missing ?? required[0]).accepts[0];
    const expiry = new Date(); expiry.setFullYear(expiry.getFullYear() + 2);
    const fields: DocFields = { entityName: draft.company.legalName };
    if (type === 'INCORPORATION') fields.expiryDate = expiry.toISOString().slice(0, 10);
    else if (type === 'BANK_LETTER') fields.accountNumber = draft.banking.iban || draft.banking.accountNumber;
    else fields.taxId = draft.tax.idNumber;
    setDocs([...draft.documents, { id: newDocId(), fileName: `simulated-${type.toLowerCase().replace('_', '-')}`, declaredType: type, fields }]);
  }

  return (
    <fieldset><legend>Compliance documents</legend>
      <p className="hint">{country ? `Required for ${countryName(country)}: ${required.map((r) => r.accepts.map((t) => DOC_LABEL[t]).join(' or ')).join(', ')}.` : 'Choose a country to see which documents are required.'}</p>
      {draft.documents.length > 0 && (
        <ul className="docs">
          {draft.documents.map((d) => {
            const field = (key: keyof DocFields, label: string, type = 'text') => (
              <label className="field"><span>{label}</span><input type={type} value={d.fields?.[key] ?? ''} onChange={(e) => change(d.id, { fields: { ...d.fields, [key]: e.target.value } })} /></label>
            );
            return (
              <li key={d.id}>
                <div className="doc-head">
                  <span className="doc-name"><b>{d.fileName}</b><small>{d.readError ?? (d.text === undefined ? 'Simulated: edit the values below' : d.text.trim() ? 'Text extracted from file' : 'No readable text found')}</small></span>
                  <label className="field"><span className="sr">Type of {d.fileName}</span>
                    <select value={d.declaredType} onChange={(e) => change(d.id, { declaredType: e.target.value as DocType })}>
                      {(Object.keys(DOC_LABEL) as DocType[]).map((t) => <option key={t} value={t}>{DOC_LABEL[t]}</option>)}
                    </select>
                  </label>
                  <button type="button" className="btn quiet" aria-label={`Remove ${d.fileName}`} onClick={() => setDocs(draft.documents.filter((x) => x.id !== d.id))}>Remove</button>
                </div>
                {d.text === undefined ? (
                  <div className="grid three">
                    {field('entityName', 'Name on document')}
                    {d.declaredType === 'BANK_LETTER' ? field('accountNumber', 'Account number') : d.declaredType !== 'INCORPORATION' && field('taxId', 'Tax ID')}
                    {field('expiryDate', 'Expiry date', 'date')}
                  </div>
                ) : d.text.trim() && <details><summary>Show extracted text</summary><pre>{d.text}</pre></details>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="row">
        <button type="button" className="btn" disabled={reading} onClick={() => input.current!.click()}>{reading ? 'Reading files' : 'Upload PDF or text files'}</button>
        <button type="button" className="btn" onClick={simulate}>Add a simulated document</button>
        <input ref={input} type="file" multiple hidden accept=".pdf,.txt,image/*" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void upload(files); }} />
      </div>
    </fieldset>
  );
}
