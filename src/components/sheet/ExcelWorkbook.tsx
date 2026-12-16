'use client';

/** A full-screen Excel-like window for the SF9 / SF10 form: a green title bar, the live sheet, and sheet tabs along the bottom (one per strand). */

import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/ui/Icon';

export interface ExcelWorkbookProps {
  title: string;
  /** The learner on screen. */
  who: string;
  tabs: { key: string; label: string }[];
  active: string;
  onTab: (key: string) => void;
  position: { index: number; total: number; go: (offset: number) => void };
  onClose: () => void;
  children: ReactNode;
}

export function ExcelWorkbook({ title, who, tabs, active, onTab, position, onClose, children }: ExcelWorkbookProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target as HTMLElement)?.closest('input, textarea, select')) onClose();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return createPortal(
    <div className="xlw" role="dialog" aria-modal="true" aria-label={`${title} in Excel view`}>
      <div className="xlw-top">
        <strong>{title}</strong>
        <span>{who}</span>
        <button type="button" className="icon-btn" aria-label="Previous learner" disabled={position.index <= 0} onClick={() => position.go(-1)}><Icon name="chevron-left" /></button>
        <span>{position.total ? `${position.index + 1} of ${position.total}` : '0 of 0'}</span>
        <button type="button" className="icon-btn" aria-label="Next learner" disabled={position.index < 0 || position.index >= position.total - 1} onClick={() => position.go(1)}><Icon name="chevron-right" /></button>
        <span className="xlw-space" />
        <span>Changes save automatically. Esc closes.</span>
        <button type="button" className="btn btn-sm" onClick={onClose}><Icon name="x" /> Close</button>
      </div>
      <div className="xlw-body">{children}</div>
      <div className="xlw-tabs" role="tablist" aria-label="Sheets">
        {tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={t.key === active} onClick={() => onTab(t.key)}>{t.label}</button>)}
        <span className="xlw-status">Sheet {Math.max(1, tabs.findIndex((t) => t.key === active) + 1)} of {tabs.length}</span>
      </div>
    </div>,
    document.body
  );
}
