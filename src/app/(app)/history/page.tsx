'use client';

/**
 * What is loaded in this browser (SF9 and SF10 sets), with delete (and Undo), plus the timestamped activity log
 * of the teacher's work (uploads, edits, downloads/prints, backups, restores and deletions).
 */

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useUi } from '@/components/layout/Providers';
import { removeSf10Undoable, removeSf9Undoable } from '@/lib/state/actions';
import { formatDate, formatDateTime, inputDate, prettyYear } from '@/lib/domain/format';
import { effectiveReportDate } from '@/lib/domain/reportDate';
import { pathFor } from '@/lib/domain/routes';
import { currentAccount, getState, setState, useAppState } from '@/lib/state/store';
import type { ActivityKind } from '@/lib/domain/types';

const ACTIVITY_ICONS: Record<ActivityKind, IconName> = {
  upload: 'upload',
  edit: 'pencil',
  generate: 'download',
  backup: 'cloud-upload',
  restore: 'refresh',
  delete: 'x'
};

/** Three-dot menu: the main action (Continue / Open) and Delete. */
function RowMenu({ label, href, openLabel, onDelete }: { label: string; href: string; openLabel: string; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="row-menu" ref={box}>
      <button type="button" className="btn btn-secondary btn-sm row-menu-btn" aria-label={`Actions for ${label}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      {open && (
        <div className="row-menu-list" role="menu">
          <Link role="menuitem" href={href} onClick={() => setOpen(false)}><Icon name="arrow-right" /> {openLabel}</Link>
          <button type="button" role="menuitem" className="danger" onClick={() => { setOpen(false); onDelete(); }}><Icon name="x" /> Delete</button>
        </div>
      )}
    </div>
  );
}

export default function HistoryPage() {
  const state = useAppState();
  const { toast, openModal } = useUi();
  const count = state.students.length;
  const sf10Count = state.sf10Students.length;

  function confirmDelete(what: string, detail: string, onDelete: () => () => void) {
    openModal({
      title: `Delete ${what}?`,
      body: <p>{detail} This removes it from this browser. Your original file is not changed, and you can upload it again. Right after deleting, you can press Undo.</p>,
      confirmLabel: 'Delete', cancelLabel: 'Keep it', tone: 'danger',
      onConfirm: () => { const undo = onDelete(); toast(`${what[0].toUpperCase()}${what.slice(1)} deleted.`, 'info', { label: 'Undo', onClick: undo }); }
    });
  }

  /** Empties the activity list only; uploaded learners and reports stay, and so does the current "Date created". */
  function confirmClearHistory() {
    openModal({
      title: 'Clear history?',
      body: <p>This removes every entry in the Activity list. Your SF9 and SF10 records are not deleted. Past work days will no longer be offered under Date created. Right after clearing, you can press Undo.</p>,
      confirmLabel: 'Clear history', cancelLabel: 'Keep it', tone: 'danger',
      onConfirm: () => {
        const before = getState();
        const account = currentAccount();
        setState({ activity: [], reportDate: inputDate(effectiveReportDate(before)) });
        toast('History cleared.', 'info', {
          label: 'Undo',
          onClick: () => { if (currentAccount() === account) setState((now) => ({ activity: [...now.activity, ...before.activity] })); }
        });
      }
    });
  }

  return (
    <section className="page active" aria-labelledby="history-title">
      <div className="page-heading">
        <div>
          <h1 id="history-title">Report history</h1>
          <p>Reports you have generated and the work you have done in this browser.</p>
        </div>
        <span className="pill pill-blue">Your workspace</span>
      </div>
      <article className="card workspace-card">
        <div className="card-heading">
          <h2>Report sets</h2>
          <p>Reports and drafts available in this browser session.</p>
        </div>
        <div className="history-list">
          {count > 0 && (
            <div className="history-row">
              <span className="history-icon"><Icon name="file-text" /></span>
              <div className="history-copy">
                <strong>{state.term} SF9 reports</strong>
                <span>
                  {state.generated
                    ? `${state.className} · ${count} report${count === 1 ? '' : 's'} · Generated ${formatDate(effectiveReportDate(state))}`
                    : `${state.className} · ${state.term} · ${prettyYear(state.year)} · Not generated yet`}
                </span>
              </div>
              <span className={`status-badge ${state.generated ? 'status-approved' : 'status-needs'}`}>{state.generated ? 'Ready' : 'Draft'}</span>
              <RowMenu label="the SF9 reports" href={pathFor(state.generated ? 'generated-reports' : 'report-card')} openLabel={state.generated ? 'Open' : 'Continue'}
                onDelete={() => confirmDelete('the SF9 reports', `${count} learner${count === 1 ? '' : 's'} from ${state.className}.`, removeSf9Undoable)} />
            </div>
          )}
          {sf10Count > 0 && (
            <div className="history-row">
              <span className="history-icon"><Icon name="file-text" /></span>
              <div className="history-copy">
                <strong>SF10 permanent records</strong>
                <span>{state.sf10File?.name ?? 'Built from the class grades'} · {sf10Count} learner{sf10Count === 1 ? '' : 's'}</span>
              </div>
              <span className="status-badge status-approved">Ready</span>
              <RowMenu label="the SF10 records" href={pathFor('sf10')} openLabel="Open"
                onDelete={() => confirmDelete('the SF10 records', `${sf10Count} learner${sf10Count === 1 ? '' : 's'} read from ${state.sf10File?.name ?? 'the file'}.`, removeSf10Undoable)} />
            </div>
          )}
          {count === 0 && sf10Count === 0 && (
            <div className="history-row">
              <span className="history-icon"><Icon name="file-text" /></span>
              <div className="history-copy">
                <strong>Nothing here yet</strong>
                <span>Upload a grade sheet to start a report set.</span>
              </div>
              <Link className="btn btn-primary btn-sm" style={{ gridColumn: '-2 / -1' }} href={pathFor('upload')}>Go to upload</Link>
            </div>
          )}
        </div>
      </article>
      <article className="card workspace-card">
        <div className="card-heading activity-heading">
          <div>
            <h2>Activity</h2>
            <p>Uploads, edits, downloads, prints, backups, restores and deletions saved in this browser. Newest first.</p>
          </div>
          {state.activity.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={confirmClearHistory}><Icon name="x" /> Clear history</button>
          )}
        </div>
        <div className="activity-list">
          {state.activity.length === 0 ? (
            <div className="activity-empty">
              <span className="history-icon"><Icon name="history" /></span>
              <div className="history-copy">
                <strong>No activity yet</strong>
                <span>Work you do in this workspace will be listed here.</span>
              </div>
            </div>
          ) : state.activity.map((entry, index) => (
            <div className="activity-row" key={`${entry.at}-${entry.kind}-${index}`}>
              <span className="history-icon"><Icon name={ACTIVITY_ICONS[entry.kind] ?? 'history'} /></span>
              <div className="history-copy">
                <strong>{entry.text}</strong>
                {entry.detail && <span>{entry.detail}</span>}
              </div>
              <time className="activity-time" dateTime={entry.at}>{formatDateTime(entry.at)}</time>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}
