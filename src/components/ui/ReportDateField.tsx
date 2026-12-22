'use client';

/** The date the SF9/SF10 reports were created: automatic (latest SF9/SF10 work) or picked from the days the teacher worked. Dates cloud backups too. */

import { useId } from 'react';
import { Icon } from '@/components/ui/Icon';
import { formatDate, inputDate } from '@/lib/domain/format';
import { effectiveReportDate, reportWorkDays } from '@/lib/domain/reportDate';
import { setState, useAppState } from '@/lib/state/store';

const AUTO = 'auto';

export function ReportDateField({ id, label = 'Date created', title, className = '' }: { id?: string; label?: string; title?: string; className?: string }) {
  const state = useAppState();
  const fallbackId = useId();
  const selectId = id ?? fallbackId;
  const current = effectiveReportDate(state);
  const currentValue = inputDate(current);
  const days = reportWorkDays(state.activity);
  const options = days.some((d) => inputDate(d) === currentValue) ? days : [current, ...days];
  const latest = days[0] ?? null;
  const choose = (value: string) => {
    if (value === AUTO) setState({ reportDate: latest ? inputDate(latest) : '', reportDateLocked: false });
    else setState({ reportDate: value, reportDateLocked: true });
  };
  return (
    <label className={`report-date-field ${className}`.trim()} title={title ?? 'Pick the day you worked on SF9 or SF10. Automatic follows your latest work.'} htmlFor={selectId}>
      <Icon name="calendar" />
      <span>{label}</span>
      <select id={selectId} className="report-date-select" value={state.reportDateLocked ? currentValue : AUTO} onChange={(e) => choose(e.target.value)}>
        <option value={AUTO}>Automatic · {formatDate(latest ?? current)}</option>
        {options.map((d) => <option key={inputDate(d)} value={inputDate(d)}>{formatDate(d)}</option>)}
      </select>
    </label>
  );
}
