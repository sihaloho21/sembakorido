// Netlify equivalent of the same-origin catalog proxy in server.js
// (GET /api/products -> <FEATURE_SEMBAKO_API_URL>/api/catalog/products).
//
// Behaviour intentionally mirrors server.js so Railway and Netlify answer
// identically:
// - only GET and HEAD are accepted (405 + Allow otherwise),
// - the raw query string is forwarded verbatim, no client headers/cookies,
// - upstream is called server-to-server with only `Accept: application/json`,
// - 10 second upstream timeout,
// - a single-entry 60 second in-memory cache keyed by the exact query string,
// - upstream error bodies are replaced with the CATALOG_* JSON error schema.
//
// Differences forced by the platform: the in-memory cache lives per warm
// function instance instead of one long-lived process, so successful
// responses also carry a 60 second CDN/browser cache header to keep the
// shared-cache semantics; errors are marked no-store. Security headers are
// set here because netlify.toml [[headers]] rules do not apply to function
// responses. FEATURE_SEMBAKO_API_URL may be set as a Netlify environment
// variable with the same meaning as on Railway; the default is unchanged.

const DEFAULT_FEATURE_API_BASE_URL =
    'https://paket-sembako-online-943127658752.asia-southeast1.run.app';
const CATALOG_PROXY_CACHE_SECONDS = 60;
const CATALOG_PROXY_TIMEOUT_MS = 10000;

const SECURITY_HEADERS = {
    'Content-Security-Policy-Report-Only': [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'self'",
        "script-src 'self' 'unsafe-inline' https://script.google.com https://script.googleusercontent.com https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
        "img-src 'self' data: https://ik.imagekit.io https://i.ibb.co.com https://placehold.co https://via.placeholder.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "connect-src 'self' https://script.google.com https://script.googleusercontent.com https://paket-sembako-online-943127658752.asia-southeast1.run.app https://nominatim.openstreetmap.org",
        "frame-src 'self'",
        "form-action 'self' https://wa.me"
    ].join('; '),
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), clipboard-read=(self), clipboard-write=(self), fullscreen=(self)',
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
};

let catalogProxyCache = null;

function featureApiBaseUrl() {
    const configured =
        typeof process !== 'undefined' && process.env
            ? process.env.FEATURE_SEMBAKO_API_URL
            : '';
    return (configured || DEFAULT_FEATURE_API_BASE_URL).replace(/\/$/, '');
}

function respond(request, status, body, headers) {
    const isHead = request.method === 'HEAD';
    return new Response(isHead ? null : body, {
        status,
        headers: {
            ...SECURITY_HEADERS,
            'Content-Length': String(new TextEncoder().encode(body).length),
            ...headers
        }
    });
}

function catalogError(request, status, code, message) {
    return respond(
        request,
        status,
        JSON.stringify({ success: false, error: code, message }),
        {
            'Content-Type': 'application/json; charset=UTF-8',
            'Cache-Control': 'no-store'
        }
    );
}

function catalogSuccess(request, body) {
    return respond(request, 200, body, {
        'Content-Type': 'application/json; charset=UTF-8',
        'Cache-Control': `public, max-age=${CATALOG_PROXY_CACHE_SECONDS}`,
        'Netlify-CDN-Cache-Control': `public, max-age=${CATALOG_PROXY_CACHE_SECONDS}`
    });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = CATALOG_PROXY_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

export default async function products(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return respond(request, 405, 'Method Not Allowed', {
            'Content-Type': 'text/plain; charset=UTF-8',
            Allow: 'GET, HEAD',
            'Cache-Control': 'no-store'
        });
    }

    const query = new URL(request.url).search || '';
    const now = Date.now();
    if (catalogProxyCache && catalogProxyCache.expiresAt > now && catalogProxyCache.query === query) {
        return catalogSuccess(request, catalogProxyCache.body);
    }

    try {
        const upstream = await fetchWithTimeout(
            `${featureApiBaseUrl()}/api/catalog/products${query}`,
            { headers: { Accept: 'application/json' } }
        );
        const body = await upstream.text();
        if (!upstream.ok) {
            return catalogError(
                request,
                upstream.status,
                'CATALOG_UPSTREAM_ERROR',
                'Catalog upstream request failed'
            );
        }

        catalogProxyCache = {
            query,
            body,
            expiresAt: now + CATALOG_PROXY_CACHE_SECONDS * 1000
        };
        return catalogSuccess(request, body);
    } catch (error) {
        console.error('Catalog proxy error:', error);
        const isTimeout = error && error.name === 'AbortError';
        return catalogError(
            request,
            502,
            isTimeout ? 'CATALOG_UPSTREAM_TIMEOUT' : 'CATALOG_API_UNAVAILABLE',
            isTimeout ? 'Catalog upstream request timed out' : 'Catalog API unavailable'
        );
    }
}
