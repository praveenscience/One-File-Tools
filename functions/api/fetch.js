const BLOCKED_HOSTNAMES = /^(localhost|127\.|0\.0\.0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::$|::1$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:)/i;
const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isBlockedHost(hostname) {
  const bareHost = hostname.replace(/^\[|\]$/g, "");
  return BLOCKED_HOSTNAMES.test(bareHost);
}

function validateUrl(urlString) {
  const parsedUrl = new URL(urlString);
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return new Response("Invalid URL protocol. Only http and https are supported.", {
      status: 400,
      headers: {
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  }

  if (isBlockedHost(parsedUrl.hostname)) {
    return new Response("Forbidden: private addresses are not allowed.", {
      status: 403,
      headers: {
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  }

  return null;
}

export async function onRequestGet(context) {
  const { request } = context;
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const secFetchSite = request.headers.get("sec-fetch-site");

  // Validate that the request originates from our own domain (or localhost during dev)
  let isAllowed = false;
  if (secFetchSite === "same-origin") {
    isAllowed = true;
  } else if (origin) {
    try {
      isAllowed = new URL(origin).origin === requestUrl.origin;
    } catch {
      isAllowed = false;
    }
  } else if (referer) {
    try {
      isAllowed = new URL(referer).origin === requestUrl.origin;
    } catch {
      isAllowed = false;
    }
  }

  if (!isAllowed) {
    return new Response("Access Denied: This proxy is only available for requests originating from the same domain.", {
      status: 403,
      headers: {
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  }

  const { searchParams } = requestUrl;
  const targetUrl = searchParams.get("url");

  if (!targetUrl) {
    return new Response("Missing url parameter", {
      status: 400,
      headers: {
        "Content-Type": "text/plain; charset=utf-8"
      }
    });
  }

  try {
    // Use a standard browser User-Agent so we are less likely to get blocked by websites
    const headers = new Headers();
    headers.set(
      "User-Agent",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 OneFileTools/1.0"
    );
    headers.set(
      "Accept",
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8"
    );
    headers.set("Accept-Language", "en-US,en;q=0.5");

    let currentUrl = targetUrl;
    let response;
    for (let hops = 0; ; hops++) {
      const validationError = validateUrl(currentUrl);
      if (validationError) {
        return validationError;
      }

      response = await fetch(currentUrl, {
        method: "GET",
        headers,
        redirect: "manual"
      });

      const location = response.headers.get("location");
      if (!REDIRECT_STATUSES.has(response.status) || !location) {
        break;
      }

      if (hops >= MAX_REDIRECTS) {
        return new Response("Too many redirects (maximum 5 allowed).", {
          status: 400,
          headers: {
            "Content-Type": "text/plain; charset=utf-8"
          }
        });
      }

      currentUrl = new URL(location, currentUrl).toString();
    }

    const text = await response.text();

    const responseHeaders = {
      // Never serve fetched pages as HTML on our own origin
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "X-Proxy-Success": "true"
    };
    if (origin) {
      responseHeaders["Access-Control-Allow-Origin"] = origin;
    }

    return new Response(text, {
      status: response.status,
      headers: responseHeaders
    });
  } catch (error) {
    const responseHeaders = {
      "Content-Type": "text/plain; charset=utf-8"
    };
    if (origin) {
      responseHeaders["Access-Control-Allow-Origin"] = origin;
    }
    return new Response(`Proxy Error: ${error.message}`, {
      status: 500,
      headers: responseHeaders
    });
  }
}
