import { COURSES } from '../../src/data/courses.js';

export { COURSES };

function parseCourseIds(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value));
    if (Array.isArray(parsed)) return parsed;
  } catch { /* comma-separated legacy value */ }
  return String(value).split(',');
}

// Known course ids only, de-duplicated, order kept.
export function normalizeCourseIds(value: unknown): string[] {
  return [...new Set(parseCourseIds(value).map(id => String(id).trim()).filter(id => COURSES[id]))];
}

export function totalCourseFee(courseIds: unknown): number {
  return normalizeCourseIds(courseIds).reduce((sum, id) => sum + COURSES[id].totalFee, 0);
}
