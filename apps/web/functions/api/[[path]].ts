/**
 * Cloudflare Pages Function — Same-Origin API Proxy (`/api/*`).
 * Routes `/api/*` through a zero-hop Service Binding (`API`) when bound,
 * or falls back to `API_ORIGIN` HTTPS upstream.
 * Keeps `SameSite=Lax; HttpOnly; Secure` cookies, Cloudflare Access JWT headers,
 * and short-lived signed document downloads 100% same-origin on `jobi-web.pages.dev`.
 */

interface FetcherBinding {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface PagesProxyEnv {
  API?: FetcherBinding;
  API_ORIGIN?: string;
}

export async function onRequest(context: {
  request: Request;
  env: PagesProxyEnv;
}): Promise<Response> {
  const incomingUrl = new URL(context.request.url);
  const headers = new Headers(context.request.headers);
  headers.set("X-Forwarded-Host", incomingUrl.host);
  headers.set("X-Forwarded-Proto", incomingUrl.protocol.replace(":", ""));

  const init: RequestInit = {
    method: context.request.method,
    headers,
    redirect: "manual",
  };

  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    init.body = context.request.body;
  }

  let upstream: Response;

  if (context.env.API) {
    upstream = await context.env.API.fetch(new Request(context.request.url, init));
  } else {
    const apiOrigin = (context.env.API_ORIGIN ?? "").replace(/\/+$/, "");
    if (!apiOrigin) {
      return new Response(
        JSON.stringify({
          error: "API upstream is not configured on this Cloudflare Pages environment.",
          code: "PROXY_MISCONFIGURED",
        }),
        {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        },
      );
    }
    headers.delete("host");
    const targetUrl = `${apiOrigin}${incomingUrl.pathname}${incomingUrl.search}`;
    upstream = await fetch(targetUrl, init);
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("Access-Control-Allow-Origin");

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
