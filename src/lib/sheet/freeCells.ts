/** Lets the teacher type in every cell of the school's form: cells the app does not fill itself keep what is typed in a per-learner list. */
import { formText } from '@/lib/sheet/geometry';
import { refOf, type Bindings, type SheetTemplate } from '@/lib/sheet/template';

/**
 * Cells that already change the learner (name, grades...) are left as they are. Every other cell of the form (labels, totals, averages, blank cells)
 * becomes typable; what is typed replaces the printed text and is saved with the learner under the cell's name (D9, AD24...).
 */
export function addFreeCells(template: SheetTemplate, bindings: Bindings, typed: Record<string, string> | undefined, save: (ref: string, value: string) => void, hidden: string[] = []): void {
  for (const cell of template.cells) {
    const ref = refOf(cell.r, cell.c);
    const bound = bindings.get(ref);
    if (bound?.edit || hidden.includes(ref)) continue;
    const text = typed?.[ref] ?? (bound ? bound.text : formText(cell));
    bindings.set(ref, { ...bound, text, edit: (value) => save(ref, value) });
  }
}
