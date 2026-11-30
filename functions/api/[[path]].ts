// Loomis LMS API — every /api/* request lands here. Routing and permissions live in
// functions/_lib/routes.ts; this file only dispatches.
import { error, HttpError, httpError, enforceSameOrigin } from '../_lib/http.js';
import { configure, requireUser, isSuperAdminEmail } from '../_lib/auth.js';
import { match } from '../_lib/routes.js';
import type { ApiContext } from '../_lib/model.js';

export { isSuperAdminEmail };

export const onRequest: PagesFunction<Env> = async context => {
  // `return await` matters: a bare `return route(context)` would let a rejected promise
  // skip this catch and every thrown httpError would become an opaque 500.
  try {
    return await route(context);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    return error(e instanceof HttpError ? e.message : 'Server error. Please try again.',
      e instanceof HttpError ? e.status : 500, e instanceof HttpError ? e.field : undefined);
  }
};

async function route(context: ApiContext): Promise<Response> {
  const { request, env } = context;
  configure(env);
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  enforceSameOrigin(request, method);

  const found = match(method, url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean));
  if (!found) throw httpError('Not found.', 404);

  if (found.roles === 'public') return found.handler(context);

  const user = await requireUser(context);
  if (Array.isArray(found.roles) && !found.roles.includes(user.role)) throw httpError('Not allowed.', 403);
  if (found.roles === 'super' && !isSuperAdminEmail(user.email)) throw httpError('Not allowed.', 403);
  return found.handler(context, user, found.params, url);
}
