export type UserRole = 'student' | 'faculty' | 'admin';
export type UserStatus = 'pending' | 'active' | 'suspended';
export type PaymentKind = 'payment' | 'discount' | 'refund' | 'correction';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export type InstallmentStatus = 'paid' | 'overdue' | 'due';

export type AppEnv = Env & {
  CENTER_TZ?: string;
  SUPER_ADMIN_EMAIL?: string;
};

export type ApiContext = Parameters<PagesFunction<AppEnv>>[0];

export type RouteParams = Record<string, string>;
export type JsonBody = Record<string, unknown>;

export interface UserRecord {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  course: string | null;
  courses: string | null;
  student_id: string | null;
  assigned_faculty_id: string | null;
  role: UserRole;
  status: UserStatus;
  password_hash: string | null;
  password_salt: string | null;
  fees_charged: number | null;
  enrolled_date: string | null;
  class_days: string | null;
  class_time: string | null;
  created_at: string;
  updated_at?: string;
  ledger_paid?: number;
  ledger_discount?: number;
  ledger_credited?: number;
}

export interface SerializedUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  courses: string[];
  studentId: string;
  assignedFacultyId: string;
  role: UserRole;
  status: UserStatus;
  isSuperAdmin: boolean;
  enrolledDate: string;
  createdAt: string;
  classDays: string;
  classTime: string;
  feesCharged?: number;
  paid?: number;
  discount?: number;
  balance?: number;
}

export interface LedgerEntry {
  id: string;
  kind: PaymentKind;
  amount: number;
  method: string;
  note: string;
  date: string;
  recordedBy: string;
  recordedByName: string;
  correctsId: string;
}

export interface LedgerEntryPayload {
  kind: PaymentKind;
  amount: number;
  note: string;
  method: string;
  correctsId: string;
}

export interface LedgerEntryCreatedResponse {
  entry: Pick<LedgerEntry, 'id' | 'kind' | 'amount'>;
  balance: number;
}

export interface AttendanceRecord {
  id: string;
  student_id: string;
  marked_by: string;
  date: string;
  course_id: string;
  status: AttendanceStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceSubmissionPayload {
  studentId: string;
  date: string;
  courseId: string;
  status: AttendanceStatus;
  notes: string;
}

export type AttendanceResponseRecord =
  Pick<AttendanceRecord, 'date' | 'course_id' | 'status'>
  & Partial<Omit<AttendanceRecord, 'date' | 'course_id' | 'status'>>;

export interface AttendanceListResponse {
  attendance: AttendanceResponseRecord[];
}

export interface ApiErrorResponse {
  error: string;
  field?: string;
}

export function isJsonObject(value: unknown): value is JsonBody {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isUserRecord(value: unknown): value is UserRecord {
  if (!isJsonObject(value)) return false;
  return typeof value.id === 'string'
    && typeof value.first_name === 'string'
    && typeof value.last_name === 'string'
    && typeof value.email === 'string'
    && isOptionalString(value.phone)
    && isOptionalString(value.course)
    && isOptionalString(value.courses)
    && isOptionalString(value.student_id)
    && isOptionalString(value.assigned_faculty_id)
    && (value.role === 'student' || value.role === 'faculty' || value.role === 'admin')
    && (value.status === 'pending' || value.status === 'active' || value.status === 'suspended')
    && isOptionalString(value.password_hash)
    && isOptionalString(value.password_salt)
    && (value.fees_charged === undefined || value.fees_charged === null || typeof value.fees_charged === 'number')
    && isOptionalString(value.enrolled_date)
    && isOptionalString(value.class_days)
    && isOptionalString(value.class_time)
    && typeof value.created_at === 'string'
    && (value.updated_at === undefined || typeof value.updated_at === 'string')
    && (value.ledger_paid === undefined || typeof value.ledger_paid === 'number')
    && (value.ledger_discount === undefined || typeof value.ledger_discount === 'number')
    && (value.ledger_credited === undefined || typeof value.ledger_credited === 'number');
}

export function isAttendanceResponseRecord(value: unknown): value is AttendanceResponseRecord {
  if (!isJsonObject(value) || typeof value.date !== 'string' || typeof value.course_id !== 'string'
    || (value.status !== 'present' && value.status !== 'absent' && value.status !== 'late' && value.status !== 'excused')) {
    return false;
  }
  const optionalStrings = ['id', 'student_id', 'marked_by', 'created_at', 'updated_at'];
  return optionalStrings.every(key => value[key] === undefined || typeof value[key] === 'string')
    && (value.notes === undefined || value.notes === null || typeof value.notes === 'string');
}

function isOptionalString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}
