// The course catalog, shared with the API (public/data/courses.js).
import { COURSES } from '/data/courses.js';
import { h } from './dom.js';

export { COURSES };

export const courseName = id => COURSES[id]?.name || id || '—';
export const courseNames = ids => (ids || []).map(courseName).join(', ') || '—';
export const courseFee = ids => (ids || []).reduce((sum, id) => sum + (COURSES[id]?.totalFee || 0), 0);

// <optgroup>s by category, for <select> or <select multiple>.
export function courseOptions(selected = []) {
  const chosen = new Set(selected);
  const groups = new Map();
  for (const [id, course] of Object.entries(COURSES)) {
    if (!groups.has(course.category)) groups.set(course.category, []);
    groups.get(course.category).push(h('option', { value: id, selected: chosen.has(id) }, course.name));
  }
  return [...groups].map(([label, options]) => h('optgroup', { label }, options));
}
