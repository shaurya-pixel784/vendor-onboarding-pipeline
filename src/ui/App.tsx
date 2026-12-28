import { useEffect, useMemo, useRef, useState } from 'react';
import type { Run, Submission } from '../engine/types';
import { runPipeline } from '../engine/pipeline';
import { emptySubmission } from '../engine/intake';
import { createLlm, type LlmSettings } from '../engine/llm';
import { buildSeedRuns } from '../data/seed';
import { loadLlm, loadRuns, saveLlm, saveRuns, trim } from '../lib/store';
import { NewSubmission } from './NewSubmission';
import { RunView } from './RunView';
import { Dashboard } from './Dashboard';
import { SettingsDialog } from './SettingsDialog';
import { Glyph } from './bits';

type View = 'new' | 'run' | 'dashboard';
/** The URL hash holds the view, so the back button and deep links work: #/run/VO-... */
function readHash(): { view: View; id?: string } {
  const [, view, id] = location.hash.split('/');
  return view === 'run' || view === 'dashboard' ? { view, id } : { view: 'new' };
}
const go = (path: string) => { location.hash = `/${path}`; };

export function App() {
  const [route, setRoute] = useState(readHash);
  const [runs, setRuns] = useState<Run[] | null>(loadRuns);
  const [live, setLive] = useState<Run>();
  const [draft, setDraft] = useState<Submission>(emptySubmission);
  const [llm, setLlm] = useState<LlmSettings | undefined>(loadLlm);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [stepThrough, setStepThrough] = useState(true);
  const [saveFailed, setSaveFailed] = useState(false);
  const busy = useRef(false);
  const running = !!live && !live.decision;

  useEffect(() => {
    const onHash = () => { setRoute(readHash()); window.scrollTo(0, 0); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { if (!runs) buildSeedRuns().then((seed) => setRuns((r) => r ?? seed)); }, [runs]);
  useEffect(() => { if (runs) setSaveFailed(!saveRuns(runs)); }, [runs]);

  const activeVendors = useMemo(() => (runs ?? []).filter((r) => r.decision?.status === 'APPROVED'), [runs]);

  async function start(submission: Submission) {
    if (busy.current || !runs) return;
    busy.current = true;
    try {
      const done = await runPipeline(structuredClone(submission), {
        activeVendors, llm: createLlm(llm), paceMs: stepThrough ? 600 : 0,
        onUpdate: (r) => {
          setLive(r);
          if (r.stages[0].status === 'running' && !r.stages[0].checks.length) go(`run/${r.id}`);
        },
      });
      setRuns((prev) => trim([done, ...(prev ?? [])]));
    } finally { busy.current = false; }
  }

  /** Several files at once: run each at full speed, in order, then show the results together. */
  async function startBatch(submissions: Submission[]) {
    if (busy.current || !runs) return;
    busy.current = true;
    try {
      let all = runs;
      for (const s of submissions) {
        // Each run sees the vendors approved before it, exactly as if they were submitted one by one.
        const done = await runPipeline(s, { activeVendors: all.filter((r) => r.decision?.status === 'APPROVED'), llm: createLlm(llm) });
        all = trim([done, ...all]);
      }
      setRuns(all);
      go('dashboard');
    } finally { busy.current = false; }
  }

  const shown = route.id ? (live?.id === route.id ? live : runs?.find((r) => r.id === route.id)) : live;
  const tab = (view: View, label: string, path: string = view) => (
    <a href={`#/${path}`} aria-current={route.view === view ? 'page' : undefined}><Glyph name={view} />{label}{view === 'run' && running && <span className="live-dot" />}</a>
  );

  return (
    <div className="shell">
      <header className="side">
        <strong className="brand">Vendor Onboarding Desk</strong>
        <nav aria-label="Main">
          {tab('new', 'New submission')}
          {tab('run', 'Live run', live ? `run/${live.id}` : 'run')}
          {tab('dashboard', 'Dashboard')}
        </nav>
        <button className="assist" onClick={() => setSettingsOpen(true)}><Glyph name="spark" />AI assist: {createLlm(llm) ? 'on' : 'off'}</button>
      </header>
      <main>
        {saveFailed && <p className="notice bad flush" role="alert">This browser could not save the run history. Runs will be lost when you close the tab.</p>}
        {route.view === 'new' && <NewSubmission draft={draft} setDraft={setDraft} onRun={start} onBatch={startBatch} running={running || !runs} stepThrough={stepThrough} setStepThrough={setStepThrough} />}
        {route.view === 'run' && <RunView key={shown?.id} run={shown} onEdit={(s) => { setDraft(structuredClone(s)); go('new'); }} />}
        {route.view === 'dashboard' && <Dashboard runs={runs ?? []} onReset={async () => { setLive(undefined); setRuns(await buildSeedRuns()); }} resetDisabled={running} />}
      </main>
      {settingsOpen && <SettingsDialog value={llm} onClose={() => setSettingsOpen(false)} onSave={(s) => { setLlm(s); saveLlm(s); }} />}
    </div>
  );
}
