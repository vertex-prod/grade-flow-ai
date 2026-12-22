/** Shared types: Student, grades, attendance, SF10 records and the whole AppState. */
export type Period = 'q1' | 'q2' | 'q3' | 'q4' | 'final';
export type GradeValue = number | string | null | undefined;
export type Grades = Record<string, Partial<Record<Period, GradeValue>>>;

export interface Attendance {
  present: number | null;
  total: number | null;
  months: Record<string, number | null | undefined>;
  schoolDays: Record<string, number | null | undefined>;
  absent: Record<string, number | null | undefined>;
}

export interface Sf10Row {
  category: string; subject: string; q1: string; q2: string; final: string; action: string;
}
export interface Sf10Remedial {
  from: string; to: string; school: string; schoolId: string; teacher: string;
  rows: { category: string; subject: string; final: string; remedialMark: string; recomputed: string; action: string }[];
}
export interface Sf10Semester {
  school: string; schoolId: string; gradeLevel: string; sy: string; sem: string; track: string; section: string;
  rows: Sf10Row[]; average: string; averageAction: string; remarks: string;
  adviser: string; principal: string; dateChecked: string; remedial: Sf10Remedial;
  /** Set once the principal line was typed in: it prints exactly as typed (no ", SHS PRINCIPAL" added, no capitals forced). */
  principalExact?: boolean;
}
export interface Sf10Data {
  eligibility: Record<string, string | boolean>;
  semesters: Sf10Semester[];
  completion: Record<string, string>;
}

export interface Student {
  id: number;
  roll: string;
  name: string;
  lastName?: string;
  firstName?: string;
  middleName?: string;
  age: string;
  sex: string;
  lrn: string;
  birthdate?: string;
  /** Set when one upload holds several sections (school-wide list); overrides the class-level values on the card. */
  section?: string;
  strand?: string;
  adviser?: string;
  grades: Grades;
  attendance: Attendance;
  transfer: Record<string, string>;
  /** Text typed straight into a cell of the SF9 / SF10 Excel form that the app does not fill itself, by cell name (e.g. AD24). */
  sheetEdits?: Record<string, string>;
  observedValues: Record<string, Record<string, string>>;
  comment: string;
  commentReviewed: boolean;
  traits: { participation: string; collaboration: string; workHabits: string } | null;
  nextSteps: string[] | null;
  sf10?: Sf10Data;
}

export interface SchoolInfo {
  name: string; address: string; principal: string; department: string; region: string; division: string; logo: string;
}

export interface UploadInfo {
  name: string; size: number; rows: number; type: 'class'; parsedAt: Date; mode: string; files: string[];
  classDetails: Record<string, string>;
  ai: { mapping: { col: number; header: string; field: string }[]; warnings: string[]; sheet: string } | null;
}

export type PageId =
  | 'upload' | 'verification' | 'report-card' | 'generated-reports'
  | 'sf10' | 'summary' | 'history' | 'settings' | 'help';

export type ActivityKind = 'upload' | 'edit' | 'generate' | 'backup' | 'restore' | 'delete';
/** One thing the teacher did in this browser, newest first, kept in AppState.activity and inside backups. */
export interface ActivityEntry {
  /** ISO timestamp of the action (or of the latest edit when consecutive edits were merged). */
  at: string;
  kind: ActivityKind;
  text: string;
  detail?: string;
}

export interface AppState {
  school: SchoolInfo;
  teacher: string;
  year: string;
  term: string;
  className: string;
  strand: string;
  gradeLevel: string;
  section: string;
  studentStatus: string;
  graduationStatus: string;
  gradingScale: 'percentage' | 'deped';
  students: Student[];
  sf10Students: Student[];
  sf10File: { name: string; size: number; warnings: string[] } | null;
  upload: UploadInfo | null;
  processed: boolean;
  processing: boolean;
  progress: number;
  generated: boolean;
  generatedAt: Date | null;
  /** Recent work done in this browser (uploads, edits, downloads/prints, backups, restores, deletes), newest first. */
  activity: ActivityEntry[];
  /** Date the SF9 and SF10 reports were created, as YYYY-MM-DD; set automatically by SF9/SF10 work. Also used for the backup date. */
  reportDate: string;
  /** True when the teacher picked the date in the "Date created" list; automatic SF9/SF10 work then leaves it alone. */
  reportDateLocked: boolean;
  selectedStudentId: number | null;
  previewIndex: number;
  sf10Index: number;
  verificationPage: number;
  verificationSearch: string;
  verificationFilter: 'all' | 'approved' | 'needs-correction' | 'low';
  reportsPage: number;
  reportsSearch: string;
  selectedReportIds: number[];
  /** The person using the app, shown in the sidebar. Filled in when they sign in or create an account (nothing is sent anywhere). */
  profile: { name: string; email: string };
  paperSize: 'a4' | 'letter';
  orientation: 'portrait' | 'landscape';
  printLayout: 'single' | 'double';
}
