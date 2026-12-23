'use client';

/** The progress card shown while observed values and attendance are being decided: each step spins while it runs, then gets a check. */

import { useEffect, useState } from 'react';
import { AI_JOB_SHOW_MS, cancelAiJob } from '@/lib/state/aiJob';

const STEPS = ['Reading the grades', 'Rating the observed values', 'Filling the attendance', 'Saving to the report cards'];
const STARTS = [0, 22, 55, 82]; // percent at which each step begins

/** Percent over time, moving at an uneven pace like real work, and never ahead of the learners actually done. */
function usePacedPercent(startedAt: number, real: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60);
    return () => window.clearInterval(id);
  }, []);
  const t = Math.min(1, Math.max(0, (now - startedAt) / AI_JOB_SHOW_MS));
  const paced = Math.floor((t + 0.035 * Math.sin(t * Math.PI * 6)) * 100);
  return t >= 1 && real >= 100 ? 100 : Math.min(99, paced, Math.max(real, 0));
}

export function Deciding({ done, total, what, startedAt }: { done: number; total: number; what: string; startedAt: number }) {
  const percent = usePacedPercent(startedAt, total ? Math.round((done / total) * 100) : 0);
  const finished = percent >= 100;
  const stage = finished ? STEPS.length : STARTS.filter((s) => percent >= s).length - 1;
  const shown = Math.round((percent / 100) * total);
  return (
    <div className={`reading is-deciding${finished ? ' is-finished' : ''}`} role="status" aria-live="polite">
      <div className="reading-head">
        <span className="reading-spinner" aria-hidden="true" />
        <div className="reading-text">
          <strong className="reading-step">{finished ? 'Done' : <>Deciding {what}<span className="reading-dots" aria-hidden="true" /></>}</strong>
          <span className="reading-file">{shown} of {total} learner{total === 1 ? '' : 's'}</span>
        </div>
        <span className="reading-time"><strong>{percent}%</strong></span>
        <button type="button" className="btn btn-secondary btn-sm reading-cancel" disabled={done >= total} onClick={cancelAiJob}>Cancel</button>
      </div>
      <div className="reading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <ol className="reading-steps" aria-hidden="true">
        {STEPS.map((text, i) => (
          <li key={text} className={i < stage ? 'done' : i === stage ? 'current' : ''}>{text}</li>
        ))}
      </ol>
    </div>
  );
}
