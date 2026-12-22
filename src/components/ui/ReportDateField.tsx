'use client';

/** The automatic date the SF9/SF10 reports were created; it follows the latest SF9/SF10 work and dates cloud backups too. */

import { Icon } from '@/components/ui/Icon';
import { formatDate, inputDate } from '@/lib/domain/format';
import { effectiveReportDate } from '@/lib/domain/reportDate';
import { useAppState } from '@/lib/state/store';

export function ReportDateField({ id, label = 'Date created', title, className = '' }: { id?: string; label?: string; title?: string; className?: string }) {
  const state = useAppState();
  const date = effectiveReportDate(state);
  return (
    <span className={`report-date-field ${className}`.trim()} title={title ?? 'Automatically set to the date you last worked on SF9 or SF10.'}>
      <Icon name="calendar" />
      <span>{label}</span>
      <time id={id} className="report-date-value" dateTime={inputDate(date)}>{formatDate(date)}</time>
    </span>
  );
}
