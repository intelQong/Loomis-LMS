// What the staff app keeps in memory between pages.
import { apiData, isStaffResponse, isStudentsResponse, type StaffMember, type Student } from '../core/api.js';
import type { SerializedUser } from '../../../functions/_lib/model.js';

interface AppState {
  user: SerializedUser | null;
  students: Student[] | null;
  staff: StaffMember[] | null;
}

export const state: AppState = { user: null, students: null, staff: null };

export const isAdmin = () => state.user?.role === 'admin';

export function currentUser(): SerializedUser {
  if (!state.user) throw new Error('The staff session is not available.');
  return state.user;
}

export async function loadStudents({ force = false }: { force?: boolean } = {}): Promise<Student[]> {
  if (!state.students || force) {
    state.students = (await apiData('students', isStudentsResponse)).students;
  }
  return state.students;
}

export async function loadStaff(): Promise<Array<StaffMember | SerializedUser>> {
  if (!isAdmin()) return state.user ? [state.user] : [];
  if (!state.staff) state.staff = (await apiData('staff', isStaffResponse)).staff;
  return state.staff;
}

export function staffName(id: string | null | undefined): string {
  if (!id) return 'Unassigned';
  const person = (state.staff || []).find(s => s.id === id) || (state.user?.id === id ? state.user : null);
  return person ? `${person.firstName} ${person.lastName}` : 'Unknown';
}

export const invalidateStudents = () => { state.students = null; };
