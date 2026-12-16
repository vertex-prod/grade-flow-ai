/** The welcome slides are for someone who opens GradeFlow for the first time on a device. Once seen (or skipped), or once signed in, they are not shown again. */
const KEY = 'gf-intro-seen';

export function introSeen(): boolean {
  try { return window.localStorage.getItem(KEY) === '1'; } catch { return true; } // storage blocked: do not trap the person in the slides
}

export function markIntroSeen(): void {
  try { window.localStorage.setItem(KEY, '1'); } catch { /* nothing to do */ }
}
