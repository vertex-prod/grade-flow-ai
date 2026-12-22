/** The functions that change a learner's SF10 when a value is edited on the page. */
import { nameParts, toSf10Data } from '@/lib/sf10/record';
import { logActivity } from '@/lib/state/activity';
import { setState } from '@/lib/state/store';
import type { AppState, Sf10Data, Sf10Row, Sf10Semester, Student } from '@/lib/domain/types';

export interface Sf10Edits {
  data: Sf10Data;
  /** Changes the learner (name, LRN, sex...). `only` keeps the change to this learner even when edits apply to everyone. */
  learner: (change: (s: Student) => Student, only?: boolean) => void;
  setName: (part: 'last' | 'first' | 'middle', value: string) => void;
  setBirth: (value: string) => void;
  eligibility: (key: string, value: string | boolean) => void;
  completion: (key: string, value: string) => void;
  semester: (index: number, change: (s: Sf10Semester) => Sf10Semester, only?: boolean) => void;
  row: (index: number, row: number, part: Partial<Sf10Row>) => void;
  addRow: (index: number) => void;
  removeRow: (index: number, row: number) => void;
}

/**
 * Everything that changes one learner's SF10, shared by the form under the record and by the record itself
 * (where the teacher taps a value and types). A record built from the class grades is copied on its first edit.
 */
export function sf10Edits(student: Student, state: AppState, all = false): Sf10Edits {
  // With `all` on, an edit is made for every learner of the list instead of just this one (except where `only` is asked).
  const learner = (change: (s: Student) => Student, only = false) => {
    const id = student.id;
    const apply = (list: Student[]) => list.map((x) => (x.id === id || (all && !only) ? change(x) : x));
    // Records read from an SF10 file live in sf10Students; otherwise the learner is one of the class roster.
    setState((s) => (s.sf10Students.length ? { sf10Students: apply(s.sf10Students) } : { students: apply(s.students) }));
    logActivity('edit', 'Edited SF10 record', all && !only ? `${student.name} and all learners` : student.name);
  };
  const sf = (change: (d: Sf10Data) => Sf10Data) => learner((s) => ({ ...s, sf10: change(toSf10Data(s, state)) }));
  // For the other learners the same semester (same grade level and semester) is changed, wherever it sits in their record.
  const semester = (index: number, change: (s: Sf10Semester) => Sf10Semester, only = false) => {
    const mine = toSf10Data(student, state).semesters[index];
    learner((s) => {
      const d = toSf10Data(s, state);
      const at = s.id === student.id ? index : d.semesters.findIndex((x) => mine && String(x.gradeLevel).trim() === String(mine.gradeLevel).trim() && String(x.sem) === String(mine.sem));
      if (at < 0) return s;
      return { ...s, sf10: { ...d, semesters: d.semesters.map((x, i) => (i === at ? change(x) : x)) } };
    }, only);
  };
  return {
    data: toSf10Data(student, state),
    learner,
    setName: (part, value) => {
      const next = { ...nameParts(student), [part]: value };
      learner((s) => ({ ...s, lastName: next.last, firstName: next.first, middleName: next.middle, name: `${next.last}, ${[next.first, next.middle].filter(Boolean).join(' ')}`.trim() }), true);
    },
    // The birth date is printed as typed once the record has its own copy.
    setBirth: (value) => learner((s) => ({ ...s, birthdate: value, sf10: toSf10Data(s, state) }), true),
    eligibility: (key, value) => sf((d) => ({ ...d, eligibility: { ...d.eligibility, [key]: value } })),
    completion: (key, value) => sf((d) => ({ ...d, completion: { ...d.completion, [key]: value } })),
    semester,
    row: (index, row, part) => semester(index, (x) => ({ ...x, rows: x.rows.map((r, n) => (n === row ? { ...r, ...part } : r)) })),
    addRow: (index) => semester(index, (x) => ({ ...x, rows: [...x.rows, { category: '', subject: '', q1: '', q2: '', final: '', action: '' }] }), true),
    removeRow: (index, row) => semester(index, (x) => ({ ...x, rows: x.rows.filter((_, n) => n !== row) }), true)
  };
}
