'use client';

/** The progress card shown while observed values and attendance are being decided: same look as the one for reading a file. */

import { cancelAiJob } from '@/lib/state/aiJob';
import { useGlide } from '@/components/ui/Reading';

const STEPS = ['Reading the grades', 'Rating the observed values', 'Filling the attendance', 'Saving to the report cards'];
const STARTS = [0, 15, 55, 90]; // percent at which each step begins

export function Deciding({ done, total, what }: { done: number; total: number; what: string }) {
  const real = total ? Math.round((done / total) * 100) : 0;
  const percent = useGlide(real >= 100 ? 100 : Math.min(real, 99));
  const stage = percent >= 100 ? STEPS.length : STARTS.filter((s) => percent >= s).length - 1;
  return (
    <div className="reading" role="status" aria-live="polite">
      <div className="reading-head">
        <span className="reading-spinner" aria-hidden="true" />
        <div className="reading-text">
          <strong className="reading-step">Deciding {what}{percent < 100 && <span className="reading-dots" aria-hidden="true" />}</strong>
          <span className="reading-file">{done} of {total} learner{total === 1 ? '' : 's'}</span>
        </div>
        <span className="reading-time"><strong>{percent}%</strong></span>
        <button type="button" className="btn btn-secondary btn-sm reading-cancel" disabled={done >= total} onClick={cancelAiJob}>Cancel</button>
      </div>
      <div className="reading-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%`, animation: 'none', background: 'var(--blue)', transition: 'width 0.3s var(--ease-soft)' }} />
      </div>
      <ol className="reading-steps" aria-hidden="true">
        {STEPS.map((text, i) => (
          <li key={text} className={i < stage ? 'done' : i === stage ? 'current' : ''}>{text}</li>
        ))}
      </ol>
    </div>
  );
}
