/** The opening animation shown when the app is opened: the logo draws itself, then the screen fades into the app. CSS only, once per visit. */

import { BrandName } from '@/components/layout/Brand';

export function Splash() {
  return (
    <div className="splash" aria-hidden="true">
      <div className="splash-inner">
        <svg className="splash-mark" viewBox="0 0 64 64">
          <rect width="64" height="64" rx="16" />
          <path className="splash-ring" pathLength="1" d="M44.3 23.4A15 15 0 1 0 47 32" />
          <path className="splash-bar" pathLength="1" d="M34 32h13" />
        </svg>
        <div className="splash-name"><BrandName /></div>
        <p className="splash-tag">SF9 report cards · SF10 permanent records</p>
        <span className="splash-line"><i /></span>
      </div>
    </div>
  );
}
