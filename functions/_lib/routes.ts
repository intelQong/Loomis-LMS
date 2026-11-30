// Every API endpoint, and who may call it. The dispatcher enforces the role column
// before any handler runs; handlers still check row ownership (faculty → own students).
//   'public' no session needed · 'any' any signed-in active user · 'super' SUPER_ADMIN_EMAIL only
import * as auth from './auth.js';
import * as students from './students.js';
import * as money from './money.js';
import * as attendance from './attendance.js';
import * as comms from './comms.js';
import * as settings from './settings.js';
import * as admin from './admin.js';
import type { ApiContext, RouteParams, UserRecord, UserRole } from './model.js';

const STAFF = ['admin', 'faculty'] as const;
const ADMIN = ['admin'] as const;

type PublicHandler = (context: ApiContext) => Promise<Response>;
type AuthenticatedHandler = (
  context: ApiContext,
  user: UserRecord,
  params: RouteParams,
  url: URL
) => Promise<Response>;
type PublicRouteDefinition = readonly [string, string, PublicHandler, 'public'];
type AuthenticatedRouteDefinition = readonly [
  string,
  string,
  AuthenticatedHandler,
  'any' | 'super' | readonly UserRole[]
];
type RouteDefinition = PublicRouteDefinition | AuthenticatedRouteDefinition;

export const ROUTES = [
  ['POST', 'auth/signup', auth.signup, 'public'],
  ['POST', 'auth/login', auth.login, 'public'],
  ['POST', 'auth/logout', auth.logout, 'public'],
  ['POST', 'auth/forgot-password', auth.forgotPassword, 'public'],
  ['GET', 'auth/me', auth.me, 'any'],
  ['POST', 'auth/change-password', auth.changePassword, 'any'],

  ['GET', 'settings/maintenance', settings.getMaintenance, 'public'],
  ['PUT', 'settings/maintenance', settings.setMaintenance, ADMIN],

  ['GET', 'students', students.list, STAFF],
  ['POST', 'students', students.create, STAFF],
  ['GET', 'students/:id', students.get, STAFF],
  ['PATCH', 'students/:id', students.update, STAFF],
  ['POST', 'students/:id/approve', students.approve, ADMIN],
  ['POST', 'students/:id/reset-password', students.resetPassword, ADMIN],

  ['GET', 'students/:id/ledger', money.getLedger, 'any'],
  ['POST', 'students/:id/ledger', money.addLedgerEntry, ADMIN],
  ['GET', 'money/summary', money.summary, ADMIN],
  ['GET', 'installments', money.listInstallments, 'any'],
  ['POST', 'installments', money.saveInstallments, ADMIN],

  ['GET', 'attendance', attendance.list, 'any'],
  ['POST', 'attendance', attendance.save, STAFF],
  ['GET', 'attendance/today', attendance.today, STAFF],
  ['GET', 'attendance/alerts', attendance.alerts, STAFF],
  ['GET', 'students/:id/attendance', attendance.forStudent, STAFF],

  ['GET', 'notifications', comms.listNotifications, 'any'],
  ['POST', 'notifications', comms.createNotification, STAFF],
  ['DELETE', 'notifications/:id', comms.deleteNotification, STAFF],
  ['GET', 'announcements', comms.listAnnouncements, 'any'],
  ['POST', 'announcements', comms.createAnnouncement, ADMIN],
  ['PATCH', 'announcements/:id', comms.updateAnnouncement, ADMIN],
  ['DELETE', 'announcements/:id', comms.deleteAnnouncement, ADMIN],
  ['GET', 'services', comms.listServices, 'any'],
  ['POST', 'services', comms.createService, ADMIN],
  ['DELETE', 'services/:id', comms.deleteService, ADMIN],
  ['GET', 'calendar', comms.listCalendar, 'any'],
  ['POST', 'calendar', comms.createCalendarEntry, ADMIN],
  ['DELETE', 'calendar/:id', comms.deleteCalendarEntry, ADMIN],

  ['GET', 'staff', admin.listStaff, ADMIN],
  ['GET', 'admin/logs', admin.listAuditLogs, ADMIN],
  ['GET', 'admin/users', admin.listUsers, 'super'],
  ['PATCH', 'admin/users/:id', admin.updateUser, 'super']
] as const satisfies readonly RouteDefinition[];

function compileRoute(route: RouteDefinition): CompiledRoute {
  if (route[3] === 'public') {
    const [method, pattern, handler] = route;
    return { method, parts: pattern.split('/'), handler, roles: 'public' };
  }
  const [method, pattern, handler, roles] = route;
  return { method, parts: pattern.split('/'), handler, roles };
}

const compiled: CompiledRoute[] = ROUTES.map(compileRoute);

export type CompiledRoute =
  | { method: string; parts: string[]; handler: PublicHandler; roles: 'public' }
  | { method: string; parts: string[]; handler: AuthenticatedHandler; roles: 'any' | 'super' | readonly UserRole[] };
type MatchedRoute = CompiledRoute & { params: RouteParams };

export function match(method: string, pathParts: string[]): MatchedRoute | null {
  for (const route of compiled) {
    if (route.method !== method || route.parts.length !== pathParts.length) continue;
    const params: RouteParams = {};
    const ok = route.parts.every((part, i) => {
      if (part.startsWith(':')) { params[part.slice(1)] = decodeURIComponent(pathParts[i]); return true; }
      return part === pathParts[i];
    });
    if (ok) return { ...route, params };
  }
  return null;
}
