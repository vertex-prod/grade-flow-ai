'use client';

/** The welcome slides a new account sees once: swipe, tap Continue, or use the arrow keys. */

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { getSupabase } from '@/lib/auth/supabase';
import { pathFor } from '@/lib/domain/routes';

/** The small picture of each slide: a few cards that slide in, in turn, each time the slide appears. */
const Card = ({ className, children, style }: { className: string; children: ReactNode; style?: React.CSSProperties }) => <div className={`ob-card ${className}`} style={style}>{children}</div>;
const Lines = ({ n = 3 }: { n?: number }) => <div className="ob-lines">{Array.from({ length: n }, (_, i) => <span key={i} style={{ width: `${88 - i * 18}%` }} />)}</div>;

const SLIDES: { title: string; text: string; art: ReactNode }[] = [
  {
    title: 'Upload your grade sheets',
    text: 'Drop in your class file. GradeFlow reads the learners, subjects and grades for you, in seconds.',
    art: (
      <>
        <Card className="ob-yellow ob-a"><div className="ob-file"><Icon name="file-sheet" /><b>Grade sheet.xlsx</b></div><Lines n={3} /></Card>
        <Card className="ob-orange ob-b"><small>Learners found</small><strong>133</strong></Card>
        <Card className="ob-white ob-c"><Icon name="sparkles" /><span>AI matched the columns</span></Card>
      </>
    )
  },
  {
    title: 'Check and fix in one place',
    text: 'Click any cell and type, like in Excel. Missing values are marked, and one switch applies a change to everyone.',
    art: (
      <>
        <Card className="ob-white ob-a"><div className="ob-grid">{Array.from({ length: 12 }, (_, i) => <span key={i} className={i === 6 ? 'on' : i % 5 === 2 ? 'warn' : ''} />)}</div></Card>
        <Card className="ob-yellow ob-b"><Icon name="alert-triangle" /><span>2 to check</span></Card>
        <Card className="ob-orange ob-c"><Icon name="users" /><span>Apply to all</span></Card>
      </>
    )
  },
  {
    title: 'Print exactly like the school form',
    text: 'SF9 and SF10 come out in the school’s own layout and paper size, as a PDF to print or an Excel file to edit.',
    art: (
      <>
        <Card className="ob-white ob-a"><div className="ob-form"><span className="head" /><Lines n={4} /><div className="ob-table"><i /><i /><i /><i /></div></div></Card>
        <Card className="ob-yellow ob-b"><Icon name="printer" /><span>PDF</span></Card>
        <Card className="ob-orange ob-c"><Icon name="file-sheet" /><span>Excel</span></Card>
      </>
    )
  },
  {
    title: 'Your data is yours alone',
    text: 'Each teacher has a private workspace. Your learners and grades stay in your account and are never shown to anyone else.',
    art: (
      <>
        <Card className="ob-yellow ob-a"><div className="ob-lock"><Icon name="lock" /></div><Lines n={2} /></Card>
        <Card className="ob-white ob-b"><Icon name="shield-check" /><span>Private to you</span></Card>
        <Card className="ob-orange ob-c"><Icon name="check-circle" /><span>Saved automatically</span></Card>
      </>
    )
  }
];

export function Onboarding() {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const [busy, setBusy] = useState(false);
  const touch = useRef<number | null>(null);
  const last = index === SLIDES.length - 1;

  const go = useCallback((to: number) => {
    if (to < 0 || to >= SLIDES.length) return;
    setDir(to > index ? 'next' : 'back');
    setIndex(to);
  }, [index]);

  async function finish() {
    if (busy) return;
    setBusy(true);
    // Remembered on the account, so the slides are not shown again, on this device or any other.
    try { await getSupabase()?.auth.updateUser({ data: { onboarded: true } }); } catch { /* the slides may show once more; nothing is lost */ }
    router.replace(pathFor('upload'));
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') last ? void finish() : go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, last, go]);

  const slide = SLIDES[index];
  return (
    <main className="ob-page">
      <div className="ob-phone" role="region" aria-roledescription="carousel" aria-label="Welcome to GradeFlow AI"
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          touch.current = null;
          if (dx < -50) { if (last) void finish(); else go(index + 1); } else if (dx > 50) go(index - 1);
        }}>
        <header className="ob-top">
          <span className="ob-brand">GRADEFLOW AI</span>
          {!last && <button type="button" className="ob-skip" onClick={() => void finish()} disabled={busy}>Skip</button>}
        </header>

        <div className={`ob-slide ob-dir-${dir}`} key={index} aria-live="polite">
          <h1>{slide.title}</h1>
          <p>{slide.text}</p>
          <div className="ob-art" aria-hidden="true">{slide.art}</div>
        </div>

        <footer className="ob-bottom">
          <div className="ob-dots" role="tablist" aria-label="Slides">
            {SLIDES.map((_, i) => <button key={i} type="button" role="tab" aria-selected={i === index} aria-label={`Slide ${i + 1} of ${SLIDES.length}`} className={i === index ? 'on' : ''} onClick={() => go(i)} />)}
          </div>
          <button type="button" className="ob-next" onClick={() => (last ? void finish() : go(index + 1))} disabled={busy}>{busy ? 'Opening…' : last ? 'Get started' : 'Continue'}</button>
        </footer>
      </div>
    </main>
  );
}
