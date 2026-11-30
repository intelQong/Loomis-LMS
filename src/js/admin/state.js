// What the staff app keeps in memory between pages.
import { api } from '../core/api.js';

export const state = { user: null, students: null, staff: null };

export const isAdmin = () => state.user?.role === 'admin';

export async function loadStudents({ force = false } = {}) {
  if (!state.students || force) state.students = (await api('students')).students;
  return state.students;
}

export async function loadStaff() {
  if (!isAdmin()) return [state.user];
  if (!state.staff) state.staff = (await api('staff')).staff;
  return state.staff;
}

export function staffName(id) {
  if (!id) return 'Unassigned';
  const person = (state.staff || []).find(s => s.id === id) || (state.user.id === id ? state.user : null);
  return person ? `${person.firstName} ${person.lastName}` : 'Unknown';
}

export const invalidateStudents = () => { state.students = null; };
