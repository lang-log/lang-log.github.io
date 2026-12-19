// What the page server (server/worker.mjs) answers, given the frame of the record pages
// (build/record-frame.json): kept apart from the Worker's entry point so the tests can run it
// with a small frame of their own (server/pages.test.mjs).

import { recordPage } from '../tools/components/record_page.mjs';

// A record's address is a path of slugs (docs/urls.md): letters, digits and hyphens.
const RECORD_PATH = /^\/(?:[a-z0-9-]+\/)+$/;
const HTML = 'text/html; charset=utf-8';

// The Worker's fetch handler. `env.ASSETS` is the site's static assets.
export function pages(frame) {
  const respond = (request, body, init) =>
    new Response(request.method === 'HEAD' ? null : body, {
      ...init,
      headers: { ...frame.headers, 'Content-Type': HTML },
    });

  async function notFound(env, request) {
    const page = await env.ASSETS.fetch(new URL('/404.html', request.url));
    return respond(request, page.body, { status: 404 });
  }

  // The values of the record at `path` ("/japonic/japanese/"), or null when there is none.
  async function values(env, request, path) {
    const res = await env.ASSETS.fetch(new URL(path + 'record.json', request.url));
    return res.ok ? (await res.json()).page : null;
  }

  return async function fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {
        status: 405,
        headers: { ...frame.headers, 'Allow': 'GET, HEAD' },
      });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    // A record's address without the closing slash goes to the one with it, as GitHub Pages did.
    if (!path.endsWith('/') && RECORD_PATH.test(path + '/')) {
      if (await values(env, request, path + '/')) {
        return Response.redirect(new URL(path + '/' + url.search, url).href, 301);
      }
      return notFound(env, request);
    }
    if (!RECORD_PATH.test(path)) return notFound(env, request);
    const v = await values(env, request, path);
    if (!v) return notFound(env, request);
    return respond(request, recordPage(frame, path.slice(1, -1), v), { status: 200 });
  };
}
