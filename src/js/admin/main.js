// Staff app (admins and faculty): boot, navigation, and the page-level actions.
import { delegate } from '../core/dom.js';
import { api, getMe } from '../core/api.js';
import { mountShell, startRouter, siteBanner, shellActions } from '../core/shell.js';
import { registerServiceWorker } from '../core/pwa.js';
import { state } from './state.js';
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

function boot(me) {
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
  const navOf = route => ({ student: 'students', roster: 'attendance' }[route] || route);
  startRouter(view, routes, { fallback: admin ? 'desk' : 'attendance', navOf });

  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  delegate(document.body, {
    ...shellActions, ...deskActions, ...studentActions, ...profileActions, ...moneyActions,
    ...attendanceActions, ...commsActions, ...settingsActions,
    'add-student': () => studentDialog().then(saved => { window.location.hash = `student/${saved.id}`; }),
    pay: async el => {
      const { student } = await api(`students/${el.dataset.id}`);
      await recordEntry(student, 'payment');
      reload();
    }
  });

  api('settings/maintenance').then(m => siteBanner(m.enabled ? 'Maintenance mode is on — students cannot use the portal.' : '')).catch(() => {});
  registerServiceWorker();
}
