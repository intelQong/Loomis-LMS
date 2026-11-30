// Staff app (admins and faculty): boot, navigation, and the page-level actions.
import { delegate } from '../core/dom.js';
import { apiData, getMe, isMaintenanceResponse, isStudentResponse } from '../core/api.js';
import { mountShell, startRouter, siteBanner, shellActions } from '../core/shell.js';
import { registerServiceWorker } from '../core/pwa.js';
import { state } from './state.js';
import type { SerializedUser } from '../../../functions/_lib/model.js';
import { deskPage, deskActions } from './desk.js';
import { studentsPage, studentActions, studentDialog } from './students.js';
import { profilePage, profileActions } from './profile.js';
import { moneyPage, moneyActions, recordEntry } from './money.js';
import { attendancePage, rosterPage, attendanceActions } from './attendance.js';
import { commsPage, commsActions } from './comms.js';
import { settingsPage, settingsActions } from './settings.js';

const user = await getMe();
if (!user) window.location.replace('/');
else if (user.role === 'student') window.location.replace('/student-dashboard.html');
else boot(user);

function boot(me: SerializedUser): void {
  state.user = me;
  const admin = me.role === 'admin';
  const nav = admin
    ? [{ id: 'desk', label: 'Desk', icon: 'home' }, { id: 'students', label: 'Students', icon: 'users' }, { id: 'money', label: 'Money', icon: 'money' },
      { id: 'attendance', label: 'Attendance', icon: 'check' }, { id: 'comms', label: 'Messages', icon: 'message' }, { id: 'settings', label: 'Settings', icon: 'settings' }]
    : [{ id: 'attendance', label: 'Today', icon: 'check' }, { id: 'students', label: 'Students', icon: 'users' },
      { id: 'comms', label: 'Messages', icon: 'message' }, { id: 'settings', label: 'Settings', icon: 'settings' }];
  const view = mountShell({ user: me, subtitle: admin ? 'Admin' : 'Faculty', nav });

  const routes = {
    attendance: attendancePage,
    roster: rosterPage,
    students: studentsPage,
    student: profilePage,
    comms: commsPage,
    settings: settingsPage,
    ...(admin ? { desk: deskPage, money: moneyPage } : {})
  };
  const navRoute: Readonly<Record<string, string>> = { student: 'students', roster: 'attendance' };
  const navOf = (route: string): string => navRoute[route] || route;
  startRouter(view, routes, { fallback: admin ? 'desk' : 'attendance', navOf });

  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  delegate(document.body, {
    ...shellActions, ...deskActions, ...studentActions, ...profileActions, ...moneyActions,
    ...attendanceActions, ...commsActions, ...settingsActions,
    'add-student': () => studentDialog().then(saved => {
      if (saved) window.location.hash = `student/${saved.id}`;
    }),
    pay: async el => {
      const { student } = await apiData(`students/${el.dataset.id}`, isStudentResponse);
      await recordEntry(student, 'payment');
      reload();
    }
  });

  apiData('settings/maintenance', isMaintenanceResponse)
    .then(m => siteBanner(m.enabled ? 'Maintenance mode is on — students cannot use the portal.' : ''))
    .catch(() => {});
  registerServiceWorker();
}
