'use client';

/** Appearance switch, encrypted backup and restore (file and cloud), and browser data controls. */

import Link from 'next/link';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { ReportDateField } from '@/components/ui/ReportDateField';
import { useUi } from '@/components/layout/Providers';
import { useTheme } from '@/components/layout/useTheme';
import { formatDate, formatDateTime, formatFileSize, inputDate, parseInputDate, reportDateFor } from '@/lib/domain/format';
import type { AppState } from '@/lib/domain/types';
import { buildBackup, MAX_BACKUP_BYTES, parseBackup, type ParsedBackup } from '@/lib/state/backup';
import { decryptBackup, encryptBackup, isEncryptedBackup, MIN_PASSPHRASE_LENGTH } from '@/lib/state/backupCrypto';
import {
  backUpNow, checkCloudBackup, decryptCloudBackupPayload, fetchCloudBackup,
  lockCloudBackup, unlockCloudBackup, useCloudBackup, type CloudBackupState
} from '@/lib/state/cloudBackup';
import { deleteAllData, getState, saveNow, setState, useAppState } from '@/lib/state/store';
import { saveBlob } from '@/lib/ui/download';

function cloudTitle(cloud: CloudBackupState): string {
  if (cloud.unlocked) return cloud.hasBackup ? 'Automatic cloud backup is on' : 'Cloud backup is on';
  if (cloud.hasBackup === true) return 'Cloud backup is locked in this browser';
  if (cloud.hasBackup === false) return 'Cloud backup is off';
  if (cloud.error) return 'Cloud backup unavailable';
  return 'Checking cloud backup…';
}

function cloudDetail(cloud: CloudBackupState): string {
  if (cloud.error) return cloud.error;
  if (cloud.unlocked) {
    if (cloud.saving) return 'Uploading encrypted backup…';
    if (cloud.dirty) return 'Changes waiting to upload…';
    if (cloud.updatedAt) return `Last cloud backup: ${formatDateTime(cloud.updatedAt)}`;
    return 'It will upload automatically once you have class data.';
  }
  if (cloud.hasBackup === true) {
    const last = cloud.updatedAt ? `Last cloud backup: ${formatDateTime(cloud.updatedAt)}. ` : '';
    return `${last}Enter your passphrase to turn automatic backup back on for this browser.`;
  }
  if (cloud.hasBackup === false) return 'Turn it on to back up automatically while you work.';
  return 'Looking for a backup in your account…';
}

export default function SettingsPage() {
  const state = useAppState();
  const cloud = useCloudBackup();
  const { theme, toggle } = useTheme();
  const { toast, openModal, closeModal } = useUi();
  const [deleting, setDeleting] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupDateRef = useRef<HTMLInputElement>(null);
  const cloudDateRef = useRef<HTMLInputElement>(null);
  const newPassRef = useRef<HTMLInputElement>(null);
  const confirmPassRef = useRef<HTMLInputElement>(null);
  const unlockPassRef = useRef<HTMLInputElement>(null);
  const cloudPassRef = useRef<HTMLInputElement>(null);
  const cloudConfirmRef = useRef<HTMLInputElement>(null);
  const cloudRestorePassRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false); // one backup action at a time; encrypting and opening take a moment

  useEffect(() => { void checkCloudBackup(); }, []);

  async function removeData() {
    setDeleting(true);
    lockCloudBackup(); // an empty browser must never upload over the cloud backup
    const ok = await deleteAllData();
    setDeleting(false);
    toast(ok ? 'All data saved in this browser was deleted. Your cloud backup was locked, not deleted.' : "Could not delete browser data. Clear this site's data in your browser settings.", ok ? 'success' : 'error');
  }

  function confirmDelete() {
    openModal({
      title: 'Delete all data from this browser?',
      body: <p>This removes the uploaded class sheets, learners, grades, and saved class details for <strong>{state.profile.email || 'this account'}</strong> from this browser and locks cloud backup here. An encrypted cloud backup in your account (if you turned it on) is not deleted and can be restored later. This cannot be undone. Download any reports you still need first.</p>,
      confirmLabel: 'Delete all data', cancelLabel: 'Keep my data', tone: 'danger',
      onConfirm: () => { void removeData(); }
    });
  }

  function downloadBackup() {
    openModal({
      title: 'Encrypt this backup',
      body: (
        <>
          <p>The backup is locked in this browser before it is saved, so the file cannot be read without this passphrase — even if it is kept in cloud storage or on a USB.</p>
          <p><strong>Keep the passphrase safe: it cannot be reset, and without it the backup cannot be restored.</strong></p>
          <div className="auth-field">
            <label htmlFor="backup-report-date">Date created (SF9 &amp; SF10)</label>
            <div className="auth-control"><Icon name="calendar" /><input ref={backupDateRef} id="backup-report-date" type="date" defaultValue={inputDate(reportDateFor(state.reportDate))} /></div>
          </div>
          <div className="auth-field">
            <label htmlFor="backup-new-passphrase">Passphrase (at least {MIN_PASSPHRASE_LENGTH} characters)</label>
            <div className="auth-control"><Icon name="lock" /><input ref={newPassRef} id="backup-new-passphrase" type="password" autoComplete="new-password" /></div>
          </div>
          <div className="auth-field">
            <label htmlFor="backup-confirm-passphrase">Type the passphrase again</label>
            <div className="auth-control"><Icon name="lock" /><input ref={confirmPassRef} id="backup-confirm-passphrase" type="password" autoComplete="new-password" /></div>
          </div>
        </>
      ),
      confirmLabel: 'Encrypt and download',
      onConfirm: () => {
        if (busyRef.current) return false;
        const day = parseInputDate(backupDateRef.current?.value);
        if (!day) { toast('Choose the date the reports and backup were created.', 'error'); return false; }
        const passphrase = newPassRef.current?.value ?? '';
        const again = confirmPassRef.current?.value ?? '';
        if (passphrase.length < MIN_PASSPHRASE_LENGTH) { toast(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`, 'error'); return false; }
        if (passphrase !== again) { toast('The two passphrases do not match.', 'error'); return false; }
        setState({ reportDate: inputDate(day) });
        void encryptAndDownload(passphrase, day);
        return false; // stays open until the file is ready, then closes
      }
    });
  }

  async function encryptAndDownload(passphrase: string, day: Date) {
    busyRef.current = true;
    try {
      const encrypted = await encryptBackup(buildBackup(getState(), day), passphrase);
      const filename = `GradeFlow-backup-${inputDate(day)}.encrypted.json`;
      const out = saveBlob(new Blob([encrypted], { type: 'application/json' }), filename);
      const learners = state.students.length;
      toast(`Downloaded encrypted ${out.filename} (${formatFileSize(out.size)}): ${learners} learner${learners === 1 ? '' : 's'}.`);
      closeModal();
    } catch (error) {
      toast(`The backup could not be encrypted. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
    }
  }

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

  async function pickBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again still works
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) { toast('That file is too big to be a GradeFlow backup.', 'error'); return; }
    let text: string;
    try { text = await file.text(); } catch { toast('That file could not be read.', 'error'); return; }
    if (isEncryptedBackup(text)) {
      openModal({
        title: 'Enter the backup passphrase',
        body: (
          <>
            <p>This backup file is encrypted. Type the passphrase that was used when it was downloaded.</p>
            <div className="auth-field">
              <label htmlFor="backup-unlock-passphrase">Passphrase</label>
              <div className="auth-control"><Icon name="lock" /><input ref={unlockPassRef} id="backup-unlock-passphrase" type="password" autoComplete="off" /></div>
            </div>
          </>
        ),
        confirmLabel: 'Unlock backup',
        onConfirm: () => {
          if (busyRef.current) return false;
          const passphrase = unlockPassRef.current?.value ?? '';
          if (!passphrase) { toast('Type the backup passphrase.', 'error'); return false; }
          void unlockBackup(text, passphrase);
          return false; // stays open until unlocked, so a wrong passphrase can be fixed and tried again
        }
      });
      return;
    }
    const parsed = parseBackup(text);
    if (!parsed.ok) { toast(parsed.error, 'error'); return; }
    askRestore(parsed);
  }

  async function unlockBackup(text: string, passphrase: string) {
    busyRef.current = true;
    try {
      const unlocked = await decryptBackup(text, passphrase);
      if (!unlocked.ok) { toast(unlocked.error, 'error'); return; }
      const parsed = parseBackup(unlocked.text);
      if (!parsed.ok) { closeModal(); toast(parsed.error, 'error'); return; }
      askRestore(parsed);
    } catch (error) {
      closeModal();
      toast(`The backup could not be opened. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
    }
  }

  async function restoreBackup(data: Partial<AppState>, learners: number, records: number) {
    setState({ ...data, reportDate: data.reportDate ?? '' });
    const ok = await saveNow();
    const count = `${learners} learner${learners === 1 ? '' : 's'}${records ? ` and ${records} SF10 record${records === 1 ? '' : 's'}` : ''}`;
    toast(ok ? `Backup restored: ${count}.` : 'The backup was loaded, but this browser did not let it be saved. Download a new backup before closing the page.', ok ? 'success' : 'error');
  }

  async function handleCloudTurnOn() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const checked = await checkCloudBackup();
      if (!checked.ok) { toast(checked.error, 'error'); return; }
      openCloudUnlockModal(checked.hasBackup);
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  function openCloudUnlockModal(existing: boolean) {
    openModal({
      title: existing ? 'Unlock cloud backup' : 'Turn on cloud backup',
      body: (
        <>
          {existing ? (
            <p>Enter the backup passphrase for this account to turn automatic backup back on in this browser.</p>
          ) : (
            <>
              <p>Choose a backup passphrase. Your workspace is locked with it in this browser before it is uploaded, so the copy in your account cannot be read without it.</p>
              <p><strong>Keep the passphrase safe: it cannot be reset, and without it the cloud backup cannot be restored.</strong></p>
            </>
          )}
          <div className="auth-field">
            <label htmlFor="cloud-report-date">Date created (SF9 &amp; SF10)</label>
            <div className="auth-control"><Icon name="calendar" /><input ref={cloudDateRef} id="cloud-report-date" type="date" defaultValue={inputDate(reportDateFor(state.reportDate))} /></div>
          </div>
          <div className="auth-field">
            <label htmlFor={existing ? 'cloud-unlock-passphrase' : 'cloud-new-passphrase'}>{existing ? 'Backup passphrase' : `Passphrase (at least ${MIN_PASSPHRASE_LENGTH} characters)`}</label>
            <div className="auth-control"><Icon name="lock" /><input ref={cloudPassRef} id={existing ? 'cloud-unlock-passphrase' : 'cloud-new-passphrase'} type="password" autoComplete={existing ? 'off' : 'new-password'} /></div>
          </div>
          {!existing && (
            <div className="auth-field">
              <label htmlFor="cloud-confirm-passphrase">Type the passphrase again</label>
              <div className="auth-control"><Icon name="lock" /><input ref={cloudConfirmRef} id="cloud-confirm-passphrase" type="password" autoComplete="new-password" /></div>
            </div>
          )}
        </>
      ),
      confirmLabel: existing ? 'Unlock cloud backup' : 'Turn on cloud backup',
      onConfirm: () => {
        if (busyRef.current) return false;
        const day = parseInputDate(cloudDateRef.current?.value);
        if (!day) { toast('Choose the date the reports and backup were created.', 'error'); return false; }
        const passphrase = cloudPassRef.current?.value ?? '';
        const again = cloudConfirmRef.current?.value ?? '';
        if (!passphrase) { toast('Type the backup passphrase.', 'error'); return false; }
        if (!existing) {
          if (passphrase.length < MIN_PASSPHRASE_LENGTH) { toast(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`, 'error'); return false; }
          if (passphrase !== again) { toast('The two passphrases do not match.', 'error'); return false; }
        }
        setState({ reportDate: inputDate(day) });
        void unlockCloud(passphrase);
        return false; // stays open until it unlocks, so a wrong passphrase can be fixed and tried again
      }
    });
  }

  async function unlockCloud(passphrase: string) {
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const result = await unlockCloudBackup(passphrase);
      if (!result.ok) { toast(result.error, 'error'); return; }
      closeModal();
      if (result.hadBackup) {
        toast('Cloud backup unlocked. Automatic backup is on for this browser.');
      } else if (result.uploaded) {
        const when = result.updatedAt ? ` (${formatDateTime(result.updatedAt)})` : '';
        toast(`Cloud backup is on. The encrypted copy was uploaded${when}.`);
      } else {
        toast('Cloud backup is on. It will upload automatically once you have class data.', 'info');
      }
    } catch (error) {
      toast(`Cloud backup could not be turned on. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  async function handleCloudBackUpNow() {
    if (busyRef.current) return;
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const result = await backUpNow();
      if (!result.ok) { toast(result.error, 'error'); return; }
      toast(`Cloud backup updated (${formatDateTime(result.updatedAt)}).`);
    } catch (error) {
      toast(`Cloud backup failed. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  function handleCloudLock() {
    lockCloudBackup();
    toast('Cloud backup locked in this browser. Enter your passphrase to turn automatic backup back on.', 'info');
  }

  async function handleCloudRestore() {
    if (busyRef.current) return;
    if (cloud.unlocked) { await restoreCloudUnlocked(); return; }
    openCloudRestoreModal();
  }

  async function restoreCloudUnlocked() {
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const fetched = await fetchCloudBackup();
      if (!fetched.ok) { toast(fetched.error, 'error'); return; }
      const decrypted = await decryptCloudBackupPayload(fetched.payload);
      if (!decrypted.ok) { toast(decrypted.error, 'error'); return; }
      const parsed = parseBackup(decrypted.text);
      if (!parsed.ok) { toast(parsed.error, 'error'); return; }
      askRestore(parsed);
    } catch (error) {
      toast(`The cloud backup could not be opened. ${(error as Error).message}`, 'error');
    } finally {
      busyRef.current = false;
      setCloudBusy(false);
    }
  }

  function openCloudRestoreModal() {
    openModal({
      title: 'Restore from cloud backup',
      body: (
        <>
          <p>This backup is encrypted. Enter the backup passphrase for this account to open it in this browser; this also turns automatic cloud backup back on for this browser.</p>
          <div className="auth-field">
            <label htmlFor="cloud-restore-passphrase">Backup passphrase</label>
            <div className="auth-control"><Icon name="lock" /><input ref={cloudRestorePassRef} id="cloud-restore-passphrase" type="password" autoComplete="off" /></div>
          </div>
        </>
      ),
      confirmLabel: 'Open cloud backup',
      onConfirm: () => {
        if (busyRef.current) return false;
        const passphrase = cloudRestorePassRef.current?.value ?? '';
        if (!passphrase) { toast('Type the backup passphrase.', 'error'); return false; }
        void restoreCloudLocked(passphrase);
        return false; // stays open until unlocked, so a wrong passphrase can be fixed and tried again
      }
    });
  }

  async function restoreCloudLocked(passphrase: string) {
    busyRef.current = true;
    setCloudBusy(true);
    try {
      const result = await unlockCloudBackup(passphrase);
      if (!result.ok) { toast(result.error, 'error'); return; }
      if (!result.hadBackup || !result.text) {
        closeModal();
        toast('There is no cloud backup to restore for this account yet.', 'error');
        return;
      }
      const parsed = parseBackup(result.text);
      if (!parsed.ok) { closeModal(); toast(parsed.error, 'error'); return; }
      askRestore(parsed);
    } catch (error) {
      closeModal();
      toast(`The cloud backup could not be opened. ${(error as Error).message}`, 'error');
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
          <p>Manage appearance and the data saved in this browser.</p>
        </div>
        <span className="pill pill-blue">Your workspace</span>
      </div>
      <div className="workspace-settings-grid">
        <article className="card workspace-card">
          <div className="card-heading"><h2>Appearance</h2><p>Choose a comfortable look for your workspace.</p></div>
          <div className="workspace-appearance">
            <span className="history-icon"><Icon name="sun" /></span>
            <div className="history-copy"><strong>Color theme</strong><span>{theme === 'dark' ? 'Dark mode' : 'Light mode'}</span></div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={toggle}>Switch theme</button>
          </div>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Data and privacy</h2><p>Your uploaded files and learner data stay in this browser unless you turn on encrypted cloud backup.</p></div>
          <p className="workspace-data-note">Signing out keeps them here. Delete them when you finish on a shared computer, and review how data is handled in the <Link className="text-link" href="/privacy">Privacy Policy</Link>.</p>
          <div className="workspace-data-actions">
            <button type="button" className="btn btn-danger btn-sm" onClick={confirmDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete all data from this browser'}</button>
            <Link className="text-link" href="/terms">Terms of Use</Link>
            <Link className="text-link" href="/contact">Contact</Link>
          </div>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Backup and restore</h2><p>Keep an encrypted copy of your class data, or bring a backup back on this computer or a new one.</p></div>
          <p className="workspace-data-note">The file is locked with a passphrase you choose before it is saved, so it cannot be read without it. Keep the passphrase safe — it cannot be reset. Restoring replaces the data saved in this browser.</p>
          <div className="workspace-date-row">
            <ReportDateField id="settings-report-date" label="Date created (SF9 & SF10)" title="Used for the backup file and cloud copy, and as the date on the SF9 and SF10 reports." />
          </div>
          <div className="workspace-data-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={downloadBackup}><Icon name="download" /> Download encrypted backup</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}><Icon name="upload" /> Restore from backup</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => void pickBackup(e)} />
          </div>
        </article>
        <article className="card workspace-card">
          <div className="card-heading"><h2>Cloud backup</h2><p>Keep an encrypted copy in your account so you can restore it on a new laptop or phone.</p></div>
          <div className="workspace-appearance workspace-cloud-status">
            <span className="history-icon"><Icon name="cloud-upload" /></span>
            <div className="history-copy"><strong>{cloudTitle(cloud)}</strong><span>{cloudDetail(cloud)}</span></div>
          </div>
          <p className="workspace-data-note">The backup is locked with your passphrase in this browser before it is uploaded; your account only holds ciphertext. The passphrase is never sent or stored — if it is forgotten, the cloud backup cannot be restored. Automatic backup runs while this browser is unlocked; enter the passphrase again after closing or reloading the app. Cloud backups use the date created in Backup and restore.</p>
          <div className="workspace-data-actions">
            {cloud.unlocked ? (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCloudBackUpNow()} disabled={cloudBusy || cloud.saving}><Icon name="cloud-upload" /> {cloud.saving ? 'Backing up…' : 'Back up now'}</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleCloudLock} disabled={cloudBusy || cloud.saving}>Lock</button>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCloudTurnOn()} disabled={cloudBusy || cloud.saving}><Icon name="lock" /> {cloud.hasBackup ? 'Unlock cloud backup' : 'Turn on cloud backup'}</button>
            )}
            {cloud.hasBackup === true && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCloudRestore()} disabled={cloudBusy || cloud.saving}><Icon name="download" /> Restore from cloud</button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
