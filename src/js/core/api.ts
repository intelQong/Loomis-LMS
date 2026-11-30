// JSON API client. Errors carry the server's message and, when given, the form field.
import type {
  AttendanceResponseRecord,
  AttendanceStatus,
  InstallmentStatus,
  LedgerEntry,
  LedgerEntryCreatedResponse,
  PaymentKind,
  SerializedUser,
  UserRole,
  UserStatus
} from '../../../functions/_lib/model.js';

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly field?: string) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
}

export type ApiValidator<T> = (value: unknown) => value is T;

export interface Student extends SerializedUser {
  role: 'student';
  feesCharged: number;
  paid: number;
  discount: number;
  balance: number;
}

export interface UserResponse {
  user: SerializedUser;
}

export interface StudentResponse {
  student: Student;
}

export interface StudentsResponse {
  students: Student[];
}

export interface StaffMember {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Exclude<UserRole, 'student'>;
}

export interface StaffResponse {
  staff: StaffMember[];
}

export interface MaintenanceResponse {
  enabled: boolean;
}

export interface LedgerRecord extends LedgerEntry {
  balanceAfter: number;
}

export interface LedgerResponse {
  entries: LedgerRecord[];
  feesCharged: number;
  balance: number;
}

export interface Installment {
  id: string;
  amount: number;
  dueDate: string;
  description: string;
  createdAt?: string;
  remaining?: number;
  status?: InstallmentStatus;
}

export interface InstallmentsResponse {
  installments: Installment[];
}

export interface AllocatedInstallment extends Installment {
  remaining: number;
  status: InstallmentStatus;
}

export interface AllocatedInstallmentsResponse {
  installments: AllocatedInstallment[];
}

export interface MoneyOwing {
  studentId: string;
  name: string;
  studentCode: string;
  balance: number;
  nextDueDate: string;
  nextDueAmount: number;
  overdue: boolean;
  dueSoon: boolean;
}

export interface MoneySummaryResponse {
  from: string;
  to: string;
  collected: number;
  outstanding: number;
  owing: MoneyOwing[];
}

export interface AttendanceClass {
  courseId: string;
  classTime: string;
  studentIds: string[];
  marked: boolean;
}

export interface TodayAttendanceResponse {
  date: string;
  weekday: string;
  classes: AttendanceClass[];
}

export interface AttendanceAlertsResponse {
  alerts: Array<{
    studentId: string;
    name: string;
    absences: number;
    lastAbsent: string | null;
  }>;
}

export interface AttendanceResponse {
  attendance: AttendanceResponseRecord[];
}

export interface AttendanceSaveResponse {
  ok: boolean;
  saved: number;
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  targetType: 'all' | 'course' | 'assigned' | 'individual';
  targetUserId: string;
  targetFacultyId: string;
  targetCourseId: string;
  sentBy: string;
  senderRole: UserRole;
  imageUrl: string;
  createdAt: string;
}

export interface NotificationsResponse {
  notifications: Notification[];
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  linkUrl: string;
  linkText: string;
  imageUrl: string;
  videoUrl: string;
  bgGradient: string;
  createdAt: string;
}

export interface AnnouncementsResponse {
  announcements: Announcement[];
}

export interface CalendarEntry {
  id: string;
  title: string;
  date: string;
  type: string | null;
  desc: string | null;
}

export interface CalendarResponse {
  calendar: CalendarEntry[];
}

export interface Service {
  id: string;
  name: string;
  desc: string | null;
  url: string;
  icon: string | null;
}

export interface ServicesResponse {
  services: Service[];
}

export interface AuditLog {
  id: string;
  admin_email: string;
  action: string;
  details: string | null;
  target_id: string | null;
  created_at: string;
}

export interface LogsResponse {
  logs: AuditLog[];
}

export interface AdminUsersResponse {
  users: SerializedUser[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNullableString(value: unknown): value is string | null {
  return value === null || isString(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isArrayOf<T>(value: unknown, isItem: ApiValidator<T>): value is T[] {
  return Array.isArray(value) && value.every(isItem);
}

function isUserRole(value: unknown): value is UserRole {
  return value === 'student' || value === 'faculty' || value === 'admin';
}

function isUserStatus(value: unknown): value is UserStatus {
  return value === 'pending' || value === 'active' || value === 'suspended';
}

function isPaymentKind(value: unknown): value is PaymentKind {
  return value === 'payment' || value === 'discount' || value === 'refund' || value === 'correction';
}

function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return value === 'present' || value === 'absent' || value === 'late' || value === 'excused';
}

function isInstallmentStatus(value: unknown): value is InstallmentStatus {
  return value === 'paid' || value === 'overdue' || value === 'due';
}

export function isSerializedUser(value: unknown): value is SerializedUser {
  if (!isRecord(value)) return false;
  return isString(value.id)
    && isString(value.firstName)
    && isString(value.lastName)
    && isString(value.email)
    && isString(value.phone)
    && isArrayOf(value.courses, isString)
    && isString(value.studentId)
    && isString(value.assignedFacultyId)
    && isUserRole(value.role)
    && isUserStatus(value.status)
    && isBoolean(value.isSuperAdmin)
    && isString(value.enrolledDate)
    && isString(value.createdAt)
    && isString(value.classDays)
    && isString(value.classTime)
    && (value.feesCharged === undefined || isNumber(value.feesCharged))
    && (value.paid === undefined || isNumber(value.paid))
    && (value.discount === undefined || isNumber(value.discount))
    && (value.balance === undefined || isNumber(value.balance));
}

export function isStudent(value: unknown): value is Student {
  return isSerializedUser(value) && value.role === 'student'
    && isNumber(value.feesCharged) && isNumber(value.paid)
    && isNumber(value.discount) && isNumber(value.balance);
}

export function isUserResponse(value: unknown): value is UserResponse {
  return isRecord(value) && isSerializedUser(value.user);
}

export function isStudentResponse(value: unknown): value is StudentResponse {
  return isRecord(value) && isStudent(value.student);
}

export function isStudentsResponse(value: unknown): value is StudentsResponse {
  return isRecord(value) && isArrayOf(value.students, isStudent);
}

function isStaffMember(value: unknown): value is StaffMember {
  return isRecord(value) && isString(value.id) && isString(value.firstName)
    && isString(value.lastName) && isString(value.email)
    && (value.role === 'admin' || value.role === 'faculty');
}

export function isStaffResponse(value: unknown): value is StaffResponse {
  return isRecord(value) && isArrayOf(value.staff, isStaffMember);
}

export function isMaintenanceResponse(value: unknown): value is MaintenanceResponse {
  return isRecord(value) && isBoolean(value.enabled);
}

function isLedgerRecord(value: unknown): value is LedgerRecord {
  return isRecord(value) && isString(value.id) && isPaymentKind(value.kind)
    && isNumber(value.amount) && isString(value.method) && isString(value.note)
    && isString(value.date) && isString(value.recordedBy) && isString(value.recordedByName)
    && isString(value.correctsId) && isNumber(value.balanceAfter);
}

export function isLedgerResponse(value: unknown): value is LedgerResponse {
  return isRecord(value) && isArrayOf(value.entries, isLedgerRecord)
    && isNumber(value.feesCharged) && isNumber(value.balance);
}

export function isLedgerEntryCreatedResponse(value: unknown): value is LedgerEntryCreatedResponse {
  if (!isRecord(value) || !isRecord(value.entry)) return false;
  return isString(value.entry.id) && isPaymentKind(value.entry.kind)
    && isNumber(value.entry.amount) && isNumber(value.balance);
}

function isInstallment(value: unknown): value is Installment {
  return isRecord(value) && isString(value.id) && isNumber(value.amount)
    && isString(value.dueDate) && isString(value.description)
    && (value.createdAt === undefined || isString(value.createdAt))
    && (value.remaining === undefined || isNumber(value.remaining))
    && (value.status === undefined || isInstallmentStatus(value.status));
}

export function isInstallmentsResponse(value: unknown): value is InstallmentsResponse {
  return isRecord(value) && isArrayOf(value.installments, isInstallment);
}

function isAllocatedInstallment(value: unknown): value is AllocatedInstallment {
  return isInstallment(value) && isNumber(value.remaining) && isInstallmentStatus(value.status);
}

export function isAllocatedInstallmentsResponse(value: unknown): value is AllocatedInstallmentsResponse {
  return isRecord(value) && isArrayOf(value.installments, isAllocatedInstallment);
}

function isMoneyOwing(value: unknown): value is MoneyOwing {
  return isRecord(value) && isString(value.studentId) && isString(value.name)
    && isString(value.studentCode) && isNumber(value.balance)
    && isString(value.nextDueDate) && isNumber(value.nextDueAmount)
    && isBoolean(value.overdue) && isBoolean(value.dueSoon);
}

export function isMoneySummaryResponse(value: unknown): value is MoneySummaryResponse {
  return isRecord(value) && isString(value.from) && isString(value.to)
    && isNumber(value.collected) && isNumber(value.outstanding)
    && isArrayOf(value.owing, isMoneyOwing);
}

function isAttendanceClass(value: unknown): value is AttendanceClass {
  return isRecord(value) && isString(value.courseId) && isString(value.classTime)
    && isArrayOf(value.studentIds, isString) && isBoolean(value.marked);
}

export function isTodayAttendanceResponse(value: unknown): value is TodayAttendanceResponse {
  return isRecord(value) && isString(value.date) && isString(value.weekday)
    && isArrayOf(value.classes, isAttendanceClass);
}

function isAttendanceResponseRecord(value: unknown): value is AttendanceResponseRecord {
  if (!isRecord(value) || !isString(value.date) || !isString(value.course_id)
    || !isAttendanceStatus(value.status)) return false;
  const optionalStrings = ['id', 'student_id', 'marked_by', 'created_at', 'updated_at'];
  return optionalStrings.every(key => value[key] === undefined || isString(value[key]))
    && (value.notes === undefined || isNullableString(value.notes));
}

export function isAttendanceResponse(value: unknown): value is AttendanceResponse {
  return isRecord(value) && isArrayOf(value.attendance, isAttendanceResponseRecord);
}

export function isAttendanceAlertsResponse(value: unknown): value is AttendanceAlertsResponse {
  return isRecord(value) && isArrayOf(value.alerts, isAttendanceAlert);
}

function isAttendanceAlert(value: unknown): value is AttendanceAlertsResponse['alerts'][number] {
  return isRecord(value) && isString(value.studentId) && isString(value.name)
    && isNumber(value.absences) && Number.isSafeInteger(value.absences) && value.absences >= 0
    && isNullableString(value.lastAbsent);
}

export function isAttendanceSaveResponse(value: unknown): value is AttendanceSaveResponse {
  return isRecord(value) && isBoolean(value.ok) && isNumber(value.saved);
}

function isNotification(value: unknown): value is Notification {
  return isRecord(value) && isString(value.id) && isString(value.title) && isString(value.body)
    && (value.targetType === 'all' || value.targetType === 'course'
      || value.targetType === 'assigned' || value.targetType === 'individual')
    && isString(value.targetUserId) && isString(value.targetFacultyId)
    && isString(value.targetCourseId) && isString(value.sentBy)
    && isUserRole(value.senderRole) && isString(value.imageUrl) && isString(value.createdAt);
}

export function isNotificationsResponse(value: unknown): value is NotificationsResponse {
  return isRecord(value) && isArrayOf(value.notifications, isNotification);
}

function isAnnouncement(value: unknown): value is Announcement {
  return isRecord(value) && isString(value.id) && isString(value.title) && isString(value.body)
    && isString(value.linkUrl) && isString(value.linkText) && isString(value.imageUrl)
    && isString(value.videoUrl) && isString(value.bgGradient) && isString(value.createdAt);
}

export function isAnnouncementsResponse(value: unknown): value is AnnouncementsResponse {
  return isRecord(value) && isArrayOf(value.announcements, isAnnouncement);
}

function isCalendarEntry(value: unknown): value is CalendarEntry {
  return isRecord(value) && isString(value.id) && isString(value.title)
    && isString(value.date) && isNullableString(value.type) && isNullableString(value.desc);
}

export function isCalendarResponse(value: unknown): value is CalendarResponse {
  return isRecord(value) && isArrayOf(value.calendar, isCalendarEntry);
}

function isService(value: unknown): value is Service {
  return isRecord(value) && isString(value.id) && isString(value.name)
    && isNullableString(value.desc) && isString(value.url) && isNullableString(value.icon);
}

export function isServicesResponse(value: unknown): value is ServicesResponse {
  return isRecord(value) && isArrayOf(value.services, isService);
}

function isAuditLog(value: unknown): value is AuditLog {
  return isRecord(value) && isString(value.id) && isString(value.admin_email)
    && isString(value.action) && isNullableString(value.details)
    && isNullableString(value.target_id) && isString(value.created_at);
}

export function isLogsResponse(value: unknown): value is LogsResponse {
  return isRecord(value) && isArrayOf(value.logs, isAuditLog);
}

export function isAdminUsersResponse(value: unknown): value is AdminUsersResponse {
  return isRecord(value) && isArrayOf(value.users, isSerializedUser);
}

export async function api(path: string, { method = 'GET', body }: ApiRequestOptions = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`/api/${path.replace(/^\/?(api\/)?/, '')}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const details = isRecord(data) ? data : {};
    const message = (isString(details.error) && details.error)
      || FALLBACK[res.status] || 'Something went wrong. Please try again.';
    throw new ApiError(message, res.status, isString(details.field) ? details.field : undefined);
  }
  return data;
}

const FALLBACK: Readonly<Record<number, string>> = {
  401: 'Please sign in again.',
  403: 'You are not allowed to do that.',
  404: 'Not found.',
  429: 'Too many attempts. Please wait a moment and try again.'
};

export async function apiData<T>(
  path: string,
  validate: ApiValidator<T>,
  options: ApiRequestOptions = {}
): Promise<T> {
  const data = await api(path, options);
  if (!validate(data)) throw new ApiError('The server returned an invalid response. Please refresh and try again.', 502);
  return data;
}

export async function getMe(): Promise<SerializedUser | null> {
  try {
    return (await apiData('auth/me', isUserResponse)).user;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
}

export async function logout(): Promise<void> {
  await api('auth/logout', { method: 'POST', body: {} }).catch(() => undefined);
  window.location.replace('/');
}
