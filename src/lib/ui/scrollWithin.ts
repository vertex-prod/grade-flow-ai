/** Scrolls a list so its marked row is visible, moving only the list itself (scrollIntoView would also scroll the whole page back up to the list). */
export function showActiveRow(list: HTMLElement | null, selector = '[aria-current="true"]'): void {
  const row = list?.querySelector<HTMLElement>(selector);
  if (!list || !row) return;
  const box = list.getBoundingClientRect(), at = row.getBoundingClientRect();
  if (at.top < box.top) list.scrollTop += at.top - box.top;
  else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
}
