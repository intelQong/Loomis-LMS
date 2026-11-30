// The course catalog, shared with the API (public/data/courses.js).
import { COURSES, type Course } from '../../data/courses.js';
import { h } from './dom.js';

export { COURSES };

export const courseName = (id: string | null | undefined): string => COURSES[id || '']?.name || id || '—';
export const courseNames = (ids: readonly string[] | null | undefined): string => (ids || []).map(courseName).join(', ') || '—';
export const courseFee = (ids: readonly string[] | null | undefined): number =>
  (ids || []).reduce((sum, id) => sum + (COURSES[id]?.totalFee || 0), 0);

// <optgroup>s by category, for <select> or <select multiple>.
export function courseOptions(selected: readonly string[] = []): HTMLOptGroupElement[] {
  const chosen = new Set(selected);
  const groups = new Map<string, HTMLOptionElement[]>();
  for (const [id, course] of Object.entries(COURSES)) {
    if (!groups.has(course.category)) groups.set(course.category, []);
    const options = groups.get(course.category);
    if (options) options.push(h('option', { value: id, selected: chosen.has(id) }, course.name));
  }
  return [...groups].map(([label, options]) => h('optgroup', { label }, options));
}
