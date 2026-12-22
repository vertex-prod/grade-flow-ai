'use client';

/** The shared date the SF9/SF10 reports were created and backups are dated with; shows today when none was chosen. */

import { Icon } from '@/components/ui/Icon';
import { inputDate, reportDateFor } from '@/lib/domain/format';
import { setState, useAppState } from '@/lib/state/store';

export function ReportDateField({ id, label = 'Date created', title, className = '' }: { id?: string; label?: string; title?: string; className?: string }) {
  const state = useAppState();
  return (
    <label className={`report-date-field ${className}`.trim()} title={title}>
      <Icon name="calendar" />
      <span>{label}</span>
      <input id={id} type="date" value={inputDate(reportDateFor(state.reportDate))} onChange={(e) => setState({ reportDate: e.target.value })} />
    </label>
  );
}
