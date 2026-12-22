'use client';

/** Automatic cloud backup, the emailed link to the backup files, restore, and links to the legal pages. */

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { ReportDateField } from '@/components/ui/ReportDateField';
import { useUi } from '@/components/layout/Providers';
import { formatDate, formatDateTime } from '@/lib/domain/format';
import type { AppState } from '@/lib/domain/types';
import { parseBackup, type ParsedBackup } from '@/lib/state/backup';
import {
  backUpNow, checkCloudBackup, fetchCloudBackup, sendBackupLink, useCloudBackup, type CloudBackupState
} from '@/lib/state/cloudBackup';
import { logActivity } from '@/lib/state/activity';
import { saveNow, setState, useAppState } from '@/lib/state/store';

function cloudTitle(cloud: CloudBackupState): string {
  if (cloud.error) return 'Cloud backup unavailable';
  if (cloud.hasBackup === null) return 'Checking cloud backup…';
  return 'Automatic cloud backup is on';
}

function cloudDetail(cloud: CloudBackupState): string {
  if (cloud.error) return cloud.error;
  if (cloud.saving) return 'Saving your SF9 and SF10 to your account…';
  if (cloud.dirty) return 'Changes waiting to be saved…';
  if (cloud.updatedAt) return `Last cloud backup: ${formatDateTime(cloud.updatedAt)}`;
  if (cloud.hasBackup === false) return 'Your SF9 and SF10 are saved to your account automatically as soon as you upload them.';
  return 'Looking for a backup in your account…';
}

export default function SettingsPage() {
  const state = useAppState();
  const cloud = useCloudBackup();
  const { toast, openModal, closeModal } = useUi();
  const [cloudBusy, setCloudBusy] = useState(false);
  const busyRef = useRef(false); // one backup action at a time

  useEffect(() => { void checkCloudBackup(); }, []);

  function askRestore(parsed: Extract<ParsedBackup, { ok: true }>) {
    const data = parsed.data;
    const learners = data.students?.length ?? 0;
    const records = data.sf10Students?.length ?? 0;
    const madeOn = parsed.exportedAt ? ` made on ${formatDate(parsed.exportedAt)}` : '';
    openModal({
      title: 'Restore this backup?',
      body: <p>This replaces the class data saved in this browser for <strong>{state.profile.email || 'this account'}</strong> with the backup{madeOn}: {learners} learner{learners === 1 ? '' : 's'}{records ? ` and ${records} SF10 record${records === 1 ? '' : 's'}` : ''}. It cannot be undone.</p>,
      confirmLabel: 'Restore backup', cancelLabel: 'Keep my data', tone: 'danger',
      onConfirm: () => { void restoreBackup(data, learners, records); }
    });
  }

  async function restoreBackup(data: Partial<AppState>, learners: number, records: number) {
    setState({ ...data, reportDate: data.reportDate ?? '', reportDateLocked: data.reportDateLocked ?? false, activity: data.activity ?? [] });
    const count = `${learners} learner${learners === 1 ? '' : 's'}${records ? ` and ${records} SF10 record${records === 1 ? '' : 's'}` : ''}`;
    logActivity('restore', 'Restored from cloud backup', count);
    const ok = await saveNow();
    toast(ok ? `Backup restored: ${count}.` : 'The backup was loaded, but this browser did not let it be saved. Try again before closing the page.', ok ? 'success' : 'error');
  }

  async function handleCloudBackUpNow() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const result = await backUpNow();
      if (!result.ok) { toast(result.error, 'error'); return; }
      logActivity('backup', 'Backed up to cloud');
      toast(`Cloud backup updated (${formatDateTime(result.updatedAt)}).`);
    } catch (error) {
      toast(`Cloud backup failed. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  async function handleCloudRestore() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const fetched = await fetchCloudBackup();
      if (!fetched.ok) { toast(fetched.error, 'error'); return; }
      const parsed = parseBackup(fetched.text);
      if (!parsed.ok) { toast(parsed.error, 'error'); return; }
      askRestore(parsed);
    } catch (error) {
      toast(`The cloud backup could not be opened. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  async function handleEmailLink() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const result = await sendBackupLink();
      if (!result.ok) { toast(result.error, 'error'); return; }
      logActivity('backup', 'Emailed the backup files link');
      toast(`We sent a link to ${result.email}. Open it in Gmail to see all your SF9 and SF10 files.`);
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  return (
    <section className="page active" aria-labelledby="settings-title">
      <div className="page-heading">
        <div>
          <h1 id="settings-title">Workspace settings</h1>
          <p>Manage the data saved in this browser.</p>
        </div>
        <span className="pill pill-blue">Your workspace</span>
      </div>
      <div className="workspace-settings-grid">
        <article className="card workspace-card">
          <div className="card-heading"><h2>Data and privacy</h2><p>Your uploaded files and learner data stay in this browser and are also copied to your account by cloud backup.</p></div>
          <ul className="workspace-points">
            <li>Signing out keeps your data on this computer.</li>
            <li>See how data is handled in the <Link className="text-link" href="/privacy">Privacy Policy</Link>.</li>
          </ul>
          <div className="workspace-card-foot">
            <span className="workspace-links"><Link className="text-link" href="/terms">Terms of Use</Link><Link className="text-link" href="/contact">Contact</Link></span>
          </div>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Cloud backup</h2><p>Your SF9 and SF10 are kept in your account, so you can download them on this computer, a new laptop, or a phone.</p></div>
          <div className="workspace-appearance workspace-cloud-status">
            <span className="history-icon"><Icon name="cloud-upload" /></span>
            <div className="history-copy"><strong>{cloudTitle(cloud)}</strong><span>{cloudDetail(cloud)}</span></div>
          </div>
          <div className="workspace-date-row">
            <ReportDateField id="settings-report-date" label="Date created (SF9 & SF10)" title="Pick the day you worked on SF9 or SF10, or leave it on Automatic. Used for the cloud backup date and as the date on the SF9 and SF10 reports." />
          </div>
          <ul className="workspace-points">
            <li>Every upload and change is saved to your account within seconds. No passphrase is needed.</li>
            <li>Only you can open it: it is protected by your sign-in.</li>
            <li><strong>Email me the link</strong> to get a sign-in link in Gmail. Tapping it opens a page with all your SF9 and SF10, ready to download on any device.</li>
            <li>Restoring replaces the data saved in this browser.</li>
          </ul>
          <div className="workspace-card-foot">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleEmailLink()} disabled={cloudBusy}><Icon name="mail" /> Email me the link</button>
            <Link className="btn btn-secondary btn-sm" href="/backup-files"><Icon name="folder" /> Open backup files</Link>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCloudBackUpNow()} disabled={cloudBusy || cloud.saving}><Icon name="cloud-upload" /> {cloud.saving ? 'Backing up…' : 'Back up now'}</button>
            {cloud.hasBackup === true && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCloudRestore()} disabled={cloudBusy || cloud.saving}><Icon name="download" /> Restore from cloud</button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
