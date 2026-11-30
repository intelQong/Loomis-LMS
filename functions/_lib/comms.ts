// Notifications (messages to students), announcements (banners), services (links), calendar.
import { json, httpError, readJson, required, oneOf, text, isIsoDate, randomId, auditStatement } from './http.js';
import { COURSES, normalizeCourseIds } from './catalog.js';
import { loadStudentFor } from './students.js';
import { isJsonObject, type ApiContext, type RouteParams, type UserRecord } from './model.js';

const MAX_IMAGE_CHARS = 960_000; // ≈ 700 KB image as a base64 data URL
type NotificationResponse = {
  id: string;
  title: string;
  body: string;
  targetType: 'all' | 'course' | 'assigned' | 'individual';
  targetUserId: string;
  targetFacultyId: string;
  targetCourseId: string;
  sentBy: string;
  senderRole: UserRecord['role'];
  imageUrl: string;
  createdAt: string;
};
type AnnouncementResponse = {
  id: string;
  title: string;
  body: string;
  linkUrl: string;
  linkText: string;
  imageUrl: string;
  videoUrl: string;
  bgGradient: string;
  createdAt: string;
};
type NotificationDbRecord = Record<string, unknown> & {
  id: string;
  title: string;
  body: string;
  target_type: NotificationResponse['targetType'];
  sent_by: string;
  sender_role: UserRecord['role'];
  created_at: string;
};
type AnnouncementDbRecord = Record<string, unknown> & {
  id: string;
  title: string;
  created_at: string;
};
type ServiceRow = {
  id: string;
  name: string;
  desc: string | null;
  url: string;
  icon: string | null;
};
type CalendarRow = {
  id: string;
  title: string;
  date: string;
  type: string | null;
  desc: string | null;
};

function stringColumn(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isNotificationTarget(value: unknown): value is NotificationResponse['targetType'] {
  return value === 'all' || value === 'course' || value === 'assigned' || value === 'individual';
}

function isNotificationRecord(value: unknown): value is NotificationDbRecord {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.title === 'string'
    && typeof value.body === 'string' && isNotificationTarget(value.target_type)
    && typeof value.sent_by === 'string'
    && (value.sender_role === 'student' || value.sender_role === 'faculty' || value.sender_role === 'admin')
    && typeof value.created_at === 'string';
}

function isAnnouncementRecord(value: unknown): value is AnnouncementDbRecord {
  return isJsonObject(value) && typeof value.id === 'string'
    && typeof value.title === 'string' && typeof value.created_at === 'string';
}

function isServiceRow(value: unknown): value is ServiceRow {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && (value.desc === null || typeof value.desc === 'string')
    && typeof value.url === 'string'
    && (value.icon === null || typeof value.icon === 'string');
}

function isCalendarRow(value: unknown): value is CalendarRow {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.title === 'string'
    && typeof value.date === 'string'
    && (value.type === null || typeof value.type === 'string')
    && (value.desc === null || typeof value.desc === 'string');
}

function requireRows<T>(rows: unknown[], isRow: (value: unknown) => value is T, label: string): T[] {
  return rows.map(row => {
    if (!isRow(row)) throw new TypeError(`Invalid ${label} record from database.`);
    return row;
  });
}

// https URLs or inline data:image URLs only; anything else (javascript:, http:) is refused.
export function imageUrl(value: unknown, field = 'imageUrl'): string {
  const v = String(value || '').trim();
  if (!v) return '';
  if (v.length > MAX_IMAGE_CHARS) throw httpError('Image is too large (max 700 KB).', 400, field);
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(v)) return v;
  if (/^https:\/\/[^\s"'<>]+$/i.test(v)) return v;
  throw httpError('Image must be an https link or an uploaded image.', 400, field);
}

function linkUrl(value: unknown, field: string): string {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^https?:\/\/[^\s"'<>]+$/i.test(v)) return v;
  throw httpError('Link must start with https://', 400, field);
}

// Only embeds the CSP frame-src allows: YouTube (privacy mode) and Vimeo.
export function videoEmbedUrl(value: unknown): string {
  let v = String(value || '').trim();
  if (!v) return '';
  if (v.startsWith('<')) v = (v.match(/src=["']([^"']+)["']/i) || [])[1] || '';
  let url;
  try { url = new URL(v); } catch { return ''; }
  if (url.protocol !== 'https:') return '';
  const host = url.hostname.replace(/^www\./, '');
  const id = (segment: string | null | undefined) => (segment && /^[\w-]+$/.test(segment) ? segment : '');
  let videoId = '';
  if (host === 'youtube.com' && url.pathname === '/watch') videoId = id(url.searchParams.get('v'));
  else if (host === 'youtu.be') videoId = id(url.pathname.split('/')[1]);
  else if ((host === 'youtube.com' || host === 'youtube-nocookie.com') && url.pathname.startsWith('/embed/')) videoId = id(url.pathname.split('/')[2]);
  if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}`;
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vimeoId = url.pathname.split('/').filter(Boolean).pop();
    if (/^\d+$/.test(vimeoId || '')) return `https://player.vimeo.com/video/${vimeoId}`;
  }
  return '';
}

const GRADIENT = /^linear-gradient\(\d{1,3}deg, ?#[0-9a-f]{6} 0%, ?#[0-9a-f]{6} 100%\)$/i;

// ---------------------------------------------------------------- notifications

function serializeNotification(value: unknown): NotificationResponse {
  if (!isNotificationRecord(value)) throw new TypeError('Invalid notification record from database.');
  const row = value;
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    targetType: row.target_type,
    targetUserId: stringColumn(row.target_user_id),
    targetFacultyId: stringColumn(row.target_faculty_id),
    targetCourseId: stringColumn(row.target_course_id),
    sentBy: row.sent_by,
    senderRole: row.sender_role,
    imageUrl: stringColumn(row.image_url),
    createdAt: row.created_at
  };
}

export async function listNotifications({ env }: ApiContext, user: UserRecord): Promise<Response> {
  let stmt;
  if (user.role === 'admin') {
    stmt = env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100');
  } else if (user.role === 'faculty') {
    stmt = env.DB.prepare('SELECT * FROM notifications WHERE sent_by = ? ORDER BY created_at DESC LIMIT 100').bind(user.id);
  } else {
    stmt = env.DB.prepare(`
      SELECT * FROM notifications
      WHERE target_type = 'all'
         OR (target_type = 'individual' AND target_user_id = ?)
         OR (target_type = 'assigned' AND target_faculty_id = ?)
         OR (target_type = 'course' AND instr(?, '"' || target_course_id || '"') > 0)
      ORDER BY created_at DESC LIMIT 50`).bind(user.id, user.assigned_faculty_id || '', JSON.stringify(normalizeCourseIds(user.courses || user.course)));
  }
  const { results } = await stmt.all();
  return json({ notifications: results.map(serializeNotification) });
}

export async function createNotification({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const body = await readJson(request);
  const title = required(body.title, 'Title', 'title').slice(0, 120);
  const message = required(body.body, 'Message', 'body').slice(0, 4000);
  const targetType = oneOf(body.targetType, user.role === 'admin' ? ['all', 'course', 'assigned', 'individual'] : ['assigned', 'individual'], 'audience', 'targetType');
  const target = { user: '', faculty: '', course: '' };

  if (targetType === 'course') {
    target.course = required(body.targetCourseId, 'Course', 'targetCourseId');
    if (!COURSES[target.course]) throw httpError('Unknown course.', 400, 'targetCourseId');
  }
  if (targetType === 'assigned') target.faculty = user.role === 'faculty' ? user.id : required(body.targetFacultyId, 'Faculty', 'targetFacultyId');
  if (targetType === 'individual') {
    const student = await loadStudentFor(env, user, required(body.targetUserId, 'Student', 'targetUserId'));
    target.user = student.id;
    if (user.role === 'faculty') target.faculty = user.id;
  }

  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
    INSERT INTO notifications (id, title, body, target_type, target_user_id, target_faculty_id, target_course_id, sent_by, sender_role, image_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, title, message, targetType, target.user, target.faculty, target.course, user.id, user.role, imageUrl(body.imageUrl)),
    auditStatement(env, user, 'SEND_NOTIFICATION', `Sent "${title}" to ${targetType}${target.course ? ` (${target.course})` : ''}`, id)
  ]);
  return json({ ok: true, id }, 201);
}

export async function deleteNotification({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const row = await env.DB.prepare('SELECT sent_by FROM notifications WHERE id = ?').bind(id).first();
  if (!row) throw httpError('Notification not found.', 404);
  if (user.role !== 'admin' && row.sent_by !== user.id) throw httpError('Not allowed.', 403);
  await env.DB.prepare('DELETE FROM notifications WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

// ---------------------------------------------------------------- announcements

function serializeAnnouncement(value: unknown): AnnouncementResponse {
  if (!isAnnouncementRecord(value)) throw new TypeError('Invalid announcement record from database.');
  const row = value;
  return {
    id: row.id,
    title: row.title,
    body: stringColumn(row.body),
    linkUrl: stringColumn(row.link_url),
    linkText: stringColumn(row.link_text),
    imageUrl: stringColumn(row.image_url),
    videoUrl: stringColumn(row.video_url),
    bgGradient: stringColumn(row.bg_gradient),
    createdAt: row.created_at
  };
}

function announcementFields(body: Record<string, unknown>): [string, string, string, string, string, string, string] {
  const videoUrl = videoEmbedUrl(body.videoUrl);
  if (body.videoUrl && !videoUrl) throw httpError('Video must be a YouTube or Vimeo link.', 400, 'videoUrl');
  const bgGradient = String(body.bgGradient || '').trim();
  if (bgGradient && !GRADIENT.test(bgGradient)) throw httpError('Invalid background.', 400, 'bgGradient');
  return [
    required(body.title, 'Title', 'title').slice(0, 120),
    text(body.body, 1000),
    linkUrl(body.linkUrl, 'linkUrl'),
    text(body.linkText, 40) || 'Learn more',
    imageUrl(body.imageUrl),
    videoUrl,
    bgGradient
  ];
}

export async function listAnnouncements({ env }: ApiContext): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT * FROM announcements WHERE active = 1 ORDER BY created_at DESC').all();
  return json({ announcements: results.map(serializeAnnouncement) });
}

export async function createAnnouncement({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const fields = announcementFields(await readJson(request));
  const id = randomId().slice(0, 16);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO announcements (id, title, body, link_url, link_text, image_url, video_url, bg_gradient, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).bind(id, ...fields, new Date().toISOString()),
    auditStatement(env, user, 'CREATE_ANNOUNCEMENT', `Created announcement "${fields[0]}"`, id)
  ]);
  return json({ ok: true, id }, 201);
}

export async function updateAnnouncement({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  if (!await env.DB.prepare('SELECT id FROM announcements WHERE id = ? AND active = 1').bind(id).first()) {
    throw httpError('Announcement not found.', 404);
  }
  const fields = announcementFields(await readJson(request));
  await env.DB.batch([
    env.DB.prepare(`UPDATE announcements SET title = ?, body = ?, link_url = ?, link_text = ?, image_url = ?, video_url = ?, bg_gradient = ?
      WHERE id = ?`).bind(...fields, id),
    auditStatement(env, user, 'UPDATE_ANNOUNCEMENT', `Updated announcement "${fields[0]}"`, id)
  ]);
  return json({ ok: true });
}

export async function deleteAnnouncement({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id),
    auditStatement(env, user, 'DELETE_ANNOUNCEMENT', `Deleted announcement ${id}`, id)
  ]);
  return json({ ok: true });
}

// ---------------------------------------------------------------- services

export async function listServices({ env }: ApiContext): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, name, desc, url, icon FROM other_services WHERE active = 1 ORDER BY created_at DESC').all();
  return json({ services: requireRows(results, isServiceRow, 'service') });
}

export async function createService({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const body = await readJson(request);
  const name = required(body.name, 'Name', 'name').slice(0, 80);
  const url = required(body.url, 'Link', 'url');
  if (!/^(https:\/\/[^\s"'<>]+|#[\w-]+)$/i.test(url)) throw httpError('Link must start with https:// (or be a #section).', 400, 'url');
  const icon = String(body.icon || '').trim();
  const id = crypto.randomUUID().slice(0, 8);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO other_services (id, name, desc, url, icon) VALUES (?, ?, ?, ?, ?)')
      .bind(id, name, text(body.desc, 300), url, icon ? imageUrl(icon, 'icon') : ''),
    auditStatement(env, user, 'CREATE_SERVICE', `Added service "${name}"`, id)
  ]);
  return json({ ok: true, id }, 201);
}

export async function deleteService({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM other_services WHERE id = ?').bind(id),
    auditStatement(env, user, 'DELETE_SERVICE', `Deleted service ${id}`, id)
  ]);
  return json({ ok: true });
}

// ---------------------------------------------------------------- calendar

export async function listCalendar({ env }: ApiContext): Promise<Response> {
  const { results } = await env.DB.prepare('SELECT id, title, date, type, desc FROM academic_calendar ORDER BY date ASC').all();
  return json({ calendar: requireRows(results, isCalendarRow, 'calendar') });
}

export async function createCalendarEntry({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const body = await readJson(request);
  const title = required(body.title, 'Title', 'title').slice(0, 120);
  const date = required(body.date, 'Date', 'date');
  if (!isIsoDate(date)) throw httpError('Invalid date.', 400, 'date');
  const type = oneOf(body.type || 'event', ['event', 'holiday', 'exam'], 'type', 'type');
  const id = crypto.randomUUID().slice(0, 8);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO academic_calendar (id, title, date, type, desc) VALUES (?, ?, ?, ?, ?)')
      .bind(id, title, date, type, text(body.desc, 300)),
    auditStatement(env, user, 'CREATE_CALENDAR', `Added ${type}: ${title} on ${date}`, id)
  ]);
  return json({ ok: true, id }, 201);
}

export async function deleteCalendarEntry({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM academic_calendar WHERE id = ?').bind(id),
    auditStatement(env, user, 'DELETE_CALENDAR', `Deleted calendar entry ${id}`, id)
  ]);
  return json({ ok: true });
}
