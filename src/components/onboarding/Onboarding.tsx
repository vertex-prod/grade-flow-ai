'use client';

/** The welcome slides a first-time visitor sees before signing in: swipe, tap Continue, or use the arrow keys. */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Brand } from '@/components/layout/Brand';
import { Icon } from '@/components/ui/Icon';
import { useAuth } from '@/lib/auth/AuthProvider';
import { markIntroSeen } from '@/lib/auth/intro';
import { pathFor } from '@/lib/domain/routes';

const Bars = ({ n = 3 }: { n?: number }) => <div className="ob-bars">{Array.from({ length: n }, (_, i) => <span key={i} style={{ width: `${92 - i * 16}%` }} />)}</div>;

/** The picture of each slide: a few clean cards that rise into place one after another. */
const SLIDES: { eyebrow: string; title: string; text: string; art: ReactNode }[] = [
  {
    eyebrow: 'Step 1 · Upload',
    title: 'Start with the file you already have',
    text: 'Drop in your class grade sheet. GradeFlow reads the learners, subjects and grades for you in seconds, so there is nothing to retype.',
    art: (
      <>
        <div className="ob-card ob-a ob-drop"><span className="ob-badge"><Icon name="cloud-upload" /></span><b>Drop your grade sheet</b><small>.xlsx or .csv</small></div>
        <div className="ob-card ob-b ob-fileRow">
          <span className="ob-badge ob-green"><Icon name="file-sheet" /></span>
          <div><b>Grade 12 · ABM.xlsx</b><small>133 learners found</small><div className="ob-progress"><i /></div></div>
        </div>
        <div className="ob-card ob-c ob-chip"><Icon name="check-circle" /> Columns matched automatically</div>
      </>
    )
  },
  {
    eyebrow: 'Step 2 · Review',
    title: 'Check and fix it in one place',
    text: 'Click any cell and type, just like in Excel. Missing values are flagged for you, and one switch applies a change to every learner.',
    art: (
      <>
        <div className="ob-card ob-a ob-sheet">
          <div className="ob-sheet-head"><span>Learner</span><span>Q1</span><span>Q2</span><span>Final</span></div>
          {[['Abanero, J.', '77', '79', '78'], ['Betito, J.', '82', '', '82'], ['Cartin, A.', '85', '83', '84'], ['Delos, M.', '90', '88', '89']].map((r, i) => (
            <div className="ob-sheet-row" key={i}>{r.map((v, j) => <span key={j} className={i === 0 && j === 2 ? 'sel' : !v ? 'miss' : ''}>{v}</span>)}</div>
          ))}
        </div>
        <div className="ob-card ob-b ob-chip ob-amber"><Icon name="alert-triangle" /> 2 to check</div>
        <div className="ob-card ob-c ob-toggle"><span>Apply to all learners</span><i className="ob-switch" /></div>
      </>
    )
  },
  {
    eyebrow: 'Step 3 · Print',
    title: 'Comes out exactly like the school form',
    text: 'SF9 report cards and SF10 permanent records use the school’s own layout and paper size. Download a PDF to print, or an Excel file to edit.',
    art: (
      <>
        <div className="ob-card ob-a ob-paper">
          <div className="ob-paper-head" />
          <div className="ob-paper-cols"><div><Bars n={4} /></div><div><div className="ob-grid">{Array.from({ length: 8 }, (_, i) => <span key={i} />)}</div></div></div>
        </div>
        <div className="ob-card ob-b ob-chip"><Icon name="printer" /> PDF · Letter</div>
        <div className="ob-card ob-c ob-chip ob-green"><Icon name="file-sheet" /> Excel</div>
      </>
    )
  },
  {
    eyebrow: 'Private by design',
    title: 'Your learners stay yours alone',
    text: 'Every teacher has a private workspace. Your learners and grades stay in your account and are never shown to anyone else.',
    art: (
      <>
        <div className="ob-card ob-a ob-shield"><span className="ob-ring" /><span className="ob-ring r2" /><span className="ob-shield-icon"><Icon name="shield-check" /></span></div>
        <div className="ob-card ob-b ob-chip"><Icon name="lock" /> Private workspace</div>
        <div className="ob-card ob-c ob-chip ob-green"><Icon name="check-circle" /> Saved automatically</div>
      </>
    )
  }
];

export function Onboarding() {
  const router = useRouter();
  const { status } = useAuth();
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const touch = useRef<number | null>(null);
  const last = index === SLIDES.length - 1;
  const signedIn = status === 'signedIn';

  const go = useCallback((to: number) => {
    if (to < 0 || to >= SLIDES.length) return;
    setDir(to > index ? 'next' : 'back');
    setIndex(to);
  }, [index]);

  /** The end of the slides: remembered on this device, so they show only once. */
  const leave = useCallback((to: string) => { markIntroSeen(); router.replace(to); }, [router]);
  const finish = () => leave(signedIn ? pathFor('upload') : '/signup');
  const skip = () => leave(signedIn ? pathFor('upload') : '/login');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { if (last) finish(); else go(index + 1); }
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, last, go, signedIn]);

  const slide = SLIDES[index];
  return (
    <main className="ob-page">
      <div className="ob-shell" role="region" aria-roledescription="carousel" aria-label="Welcome to GradeFlow AI"
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (dx < -50) { if (last) finish(); else go(index + 1); } else if (dx > 50) go(index - 1);
        }}>
        <section className="ob-copy">
          <header className="ob-top">
            <Brand className="ob-logo" />
            {!last && <button type="button" className="ob-skip" onClick={skip}>Skip</button>}
          </header>

          <div className={`ob-text ob-dir-${dir}`} key={index} aria-live="polite">
            <span className="ob-eyebrow">{slide.eyebrow}</span>
            <h1>{slide.title}</h1>
            <p>{slide.text}</p>
          </div>

          <div className="ob-bottom">
            <div className="ob-steps" role="tablist" aria-label="Slides">
              {SLIDES.map((_, i) => <button key={i} type="button" role="tab" aria-selected={i === index} aria-label={`Slide ${i + 1} of ${SLIDES.length}`} className={i === index ? 'on' : i < index ? 'done' : ''} onClick={() => go(i)} />)}
            </div>
            <div className="ob-actions">
              {index > 0 && <button type="button" className="ob-back" onClick={() => go(index - 1)} aria-label="Previous slide"><Icon name="arrow-left" /></button>}
              <button type="button" className="ob-next" onClick={() => (last ? finish() : go(index + 1))}>
                {last ? (signedIn ? 'Open my workspace' : 'Create my account') : 'Continue'}<Icon name="arrow-right" />
              </button>
            </div>
            {last && !signedIn && <p className="ob-have">Already have an account? <Link href="/login" onClick={() => markIntroSeen()}>Sign in</Link></p>}
          </div>
        </section>

        <section className={`ob-stage ob-dir-${dir}`} key={`art-${index}`} aria-hidden="true">
          <div className="ob-glow" />
          {slide.art}
        </section>
      </div>
    </main>
  );
}
