import { COURSES } from '../../public/data/courses.js';

export { COURSES };

function parseCourseIds(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* comma-separated legacy value */ }
  return String(value).split(',');
}

// Known course ids only, de-duplicated, order kept.
export function normalizeCourseIds(value) {
  return [...new Set(parseCourseIds(value).map(id => String(id).trim()).filter(id => COURSES[id]))];
}

export function totalCourseFee(courseIds) {
  return normalizeCourseIds(courseIds).reduce((sum, id) => sum + COURSES[id].totalFee, 0);
}
