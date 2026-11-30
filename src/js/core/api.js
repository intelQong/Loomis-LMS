// JSON API client. Errors carry the server's message and, when given, the form field.
export class ApiError extends Error {
  constructor(message, status, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

const FALLBACK = {
  401: 'Please sign in again.',
  403: 'You are not allowed to do that.',
  404: 'Not found.',
  429: 'Too many attempts. Please wait a moment and try again.'
};

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path.replace(/^\/?(api\/)?/, '')}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error || FALLBACK[res.status] || 'Something went wrong. Please try again.', res.status, data?.field);
  }
  return data;
}

export async function getMe() {
  try {
    return (await api('auth/me')).user;
  } catch (err) {
    if (err.status === 401 || err.status === 403) return null;
    throw err;
  }
}

export async function logout() {
  await api('auth/logout', { method: 'POST', body: {} }).catch(() => {});
  window.location.replace('/');
}
