import { useEffect, useRef, useState } from 'react';
import type { Check, Run, StageResult, Submission } from '../engine/types';
import { countryName } from '../engine/countries';
import { POLICY } from '../engine/policy';
import { vendorFile } from './vendorFile';
import { Email, Glyph, Mark, STAGE_WORD, STATUS_TEXT, formatTime } from './bits';

type Tab = 'stage' | 'email' | 'log';

/** The stage worth looking at first once a run is finished. */
const keyStage = (run: Run) => run.stages.slice(0, 5).find((s) => s.status === 'failed')
  ?? run.stages.slice(0, 5).find((s) => s.checks.some((c) => c.outcome === 'pending')) ?? run.stages[5];

/** Shows a run stage by stage. The same view serves live runs and the audit trail. */
export function RunView({ run, onEdit }: { run?: Run; onEdit: (s: Submission) => void }) {
  const [picked, setPicked] = useState<number>();
  const [tab, setTab] = useState<Tab>('stage');
  if (!run) {
    return <div className="empty"><h1>No run to show</h1><p>Start a demo scenario or submit a vendor. Each check then appears here as it happens.</p><a className="btn primary" href="#/new">New submission</a></div>;
  }
  const { decision, followUp, stages } = run;
  const c = run.submission.company;
  const current = stages.find((s) => s.status === 'running');
  const done = stages.filter((s) => !['waiting', 'running'].includes(s.status)).length;
  // Follow the live stage until the user picks one themselves.
  const shown = stages.find((s) => s.id === picked) ?? (decision ? keyStage(run) : current ?? stages[Math.max(0, done - 1)]);
  const latest = stages.flatMap((s) => s.checks).at(-1);
  const pick = (id: number) => { setPicked(id); setTab('stage'); };

  return (
    <>
      <div className="section-head">
        <div>
          <h1>{c.legalName || 'Unnamed vendor'}</h1>
          <p className="meta">{countryName(c.country)} <span>{run.id}</span> <span>{formatTime(run.startedAt)}</span>{run.sample && <span>Sample data</span>}</p>
        </div>
        {decision && (
          <div className="row">
            <button className="btn" onClick={() => onEdit(run.submission)}>Edit and resubmit</button>
            <button className="btn" onClick={() => download(run)}>Export audit log</button>
          </div>
        )}
      </div>

      <section className={`board ${decision?.status.toLowerCase() ?? 'live'}`} aria-label="Run progress">
        <div className="verdict">
          <Mark kind={decision?.status ?? 'running'} />
          <div className="verdict-text">
            <h2 aria-live="polite">{decision ? STATUS_TEXT[decision.status] : `Checking: ${current?.name ?? 'finishing up'}`}</h2>
            <p>{decision ? decision.headline : latest ? `${latest.label}: ${latest.reason}` : 'Reading the submission.'}</p>
          </div>
          {decision ? (
            <div className="verdict-side">
              {followUp && <button className="btn primary" onClick={() => setTab('email')}><Glyph name="mail" />Read vendor email</button>}
              <div className="gauge" title="Informational. The score never decides the outcome.">
                <span>Risk <b>{decision.riskLevel}</b></span>
                <span className="meter"><i style={{ width: `${Math.max(decision.riskScore, 2)}%` }} /></span>
                <small>{decision.riskScore} of 100</small>
              </div>
            </div>
          ) : <p className="count"><b>{done}</b> of 6 stages</p>}
        </div>
        <ol className="track">
          {stages.map((s) => (
            <li key={s.id} className={s.status}>
              <button onClick={() => pick(s.id)} disabled={s.status === 'waiting'} aria-pressed={tab === 'stage' && shown.id === s.id}>
                {s.status === 'waiting' ? <span className="mark num" aria-hidden="true">{s.id}</span> : <Mark kind={s.status} />}
                <span><b>{s.name}</b><small>{s.id === 6 && decision ? STATUS_TEXT[decision.status] : STAGE_WORD[s.status]}</small></span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <div className="workspace">
        <section className="panel evidence">
          <div className="tabs" role="tablist" aria-label="Run details">
            <button role="tab" aria-selected={tab === 'stage'} onClick={() => setTab('stage')}>Stage evidence</button>
            {followUp && <button role="tab" aria-selected={tab === 'email'} onClick={() => setTab('email')}>Vendor email</button>}
            <button role="tab" aria-selected={tab === 'log'} onClick={() => setTab('log')}>Full log</button>
            {!decision && picked && <button className="follow" onClick={() => { setPicked(undefined); setTab('stage'); }}>Follow live</button>}
          </div>
          {tab === 'stage' && <StageDetail key={shown.id} stage={shown} live={!decision} />}
          {tab === 'email' && followUp && <Email email={followUp} />}
          {tab === 'log' && stages.filter((s) => s.status !== 'waiting').map((s) => <StageDetail key={s.id} stage={s} />)}
        </section>
        <VendorFile run={run} />
      </div>
    </>
  );
}

function StageDetail({ stage, live }: { stage: StageResult; live?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  const running = live && stage.status === 'running';
  // Keep the newest check in sight while the stage is running.
  useEffect(() => { if (running && list.current) list.current.scrollTop = list.current.scrollHeight; }, [running, stage.checks.length]);
  return (
    <article className="stage">
      <header>
        <div><h2>{stage.id}. {stage.name}</h2><p>{stage.purpose}</p></div>
        <p className="stage-sum">{stage.checks.length} check{stage.checks.length === 1 ? '' : 's'}{stage.computeMs !== undefined && <small>computed in {stage.computeMs < 1 ? 'under 1' : Math.round(stage.computeMs)} ms</small>}</p>
      </header>
      <ul ref={list} className={running ? 'checks running' : 'checks'}>
        {stage.checks.map((c, i) => <CheckRow key={i} check={c} />)}
        {stage.status === 'running' && <li className="check working"><Mark kind="running" /><p>Checking</p></li>}
      </ul>
    </article>
  );
}

const OUTCOME_WORD: Record<Check['outcome'], string> = { pass: 'Passed', advisory: 'Note', pending: 'Fix needed', reject: 'Blocking', skip: 'Skipped' };

function CheckRow({ check }: { check: Check }) {
  const similarity = check.values?.find(([k]) => k === 'Similarity');
  const rest = similarity ? check.values!.slice(3) : check.values;
  return (
    <li className={`check ${check.outcome}`}>
      <Mark kind={check.outcome} />
      <div>
        <p className="check-title"><b>{check.label}</b> <span className="outcome">{OUTCOME_WORD[check.outcome]}</span></p>
        <p>{check.reason}</p>
        {similarity && <NameMatch a={check.values![0]} b={check.values![1]} score={parseInt(similarity[1], 10)} />}
        {!!rest?.length && <dl>{rest.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        {check.rule && <p className="rule">Rule: {check.rule}</p>}
      </div>
    </li>
  );
}

/** Two names side by side: words missing from the other name are marked, and the score sits on its scale. */
function NameMatch({ a, b, score }: { a: [string, string]; b: [string, string]; score: number }) {
  const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const side = ([label, name]: [string, string], other: string) => {
    const words = other.split(/\s+/).map(plain);
    return <div><small>{label}</small><p>{name.split(/\s+/).map((w, i) => (score === 100 || words.includes(plain(w)) ? <span key={i}>{w} </span> : <span key={i}><mark>{w}</mark> </span>))}</p></div>;
  };
  const limit = POLICY.nameReview * 100;
  return (
    <div className={`names ${score === 100 ? 'same' : score >= limit ? 'close' : 'apart'}`}>
      {side(a, b[1])}{side(b, a[1])}
      {score < 100 && <div className="score"><span className="meter"><i style={{ width: `${score}%` }} /><em style={{ left: `${limit}%` }} /></span><b>{score}% similar</b><small>{limit}% is the minimum for review</small></div>}
    </div>
  );
}

function VendorFile({ run }: { run: Run }) {
  const rows = vendorFile(run);
  const verified = rows.filter((r) => r.verdict === 'pass' || r.verdict === 'advisory').length;
  return (
    <aside className="panel file" aria-label="Vendor file">
      <div className="file-head"><h2>Vendor file</h2><span>{verified} of {rows.length} clear</span></div>
      {[...new Set(rows.map((r) => r.group))].map((g) => (
        <section key={g}><h3>{g}</h3>
          <ul>{rows.filter((r) => r.group === g).map((r, i) => (
            <li key={i} className={r.verdict ?? 'waiting'}>
              <div><small>{r.label}</small><p className={r.mono ? 'mono' : undefined}>{r.value}</p></div>
              <Mark key={r.verdict} kind={r.verdict ?? 'waiting'} /><span className="sr">{r.verdict ? OUTCOME_WORD[r.verdict] : 'Not checked yet'}</span>
            </li>
          ))}</ul>
        </section>
      ))}
    </aside>
  );
}

function download(run: Run) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: `${run.id}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
