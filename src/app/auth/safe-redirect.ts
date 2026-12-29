import { sanitizeRedirectPath } from '@/lib/utils';

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

/**
 * Validates that a redirect target is a strictly relative same-origin path
 * (blocks open redirects such as `https://evil.com`, `//evil.com`, `/\evil.com`,
 * encoded slash prefixes `/%2f/evil.com`, and control characters).
 */
export function sanitizeAuthRedirectPath(
  nextPath: string | null | undefined,
  fallback = '/',
): string {
  const base = sanitizeRedirectPath(nextPath, fallback);
  if (base === fallback && nextPath !== fallback) {
    return fallback;
  }

  if (CONTROL_CHAR_REGEX.test(base) || base.includes('\\')) {
    return fallback;
  }

  try {
    const decoded = decodeURIComponent(base);
    if (
      !decoded.startsWith('/') ||
      decoded.startsWith('//') ||
      decoded.startsWith('/\\') ||
      decoded.includes('\\') ||
      CONTROL_CHAR_REGEX.test(decoded)
    ) {
      return fallback;
    }
  } catch {
    return fallback;
  }

  try {
    const parsed = new URL(base, 'http://seekrs.local');
    if (
      parsed.origin !== 'http://seekrs.local' ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

const SAFE_HOST_REGEX =
  /^(?:[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*|\[[0-9a-fA-F:]+\])(?::\d{1,5})?$/;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function extractHostname(host: string): string {
  const lower = host.toLowerCase();
  if (lower.startsWith('[')) {
    const closeIdx = lower.indexOf(']');
    return closeIdx === -1 ? lower : lower.slice(0, closeIdx + 1);
  }
  const colonIdx = lower.indexOf(':');
  return colonIdx === -1 ? lower : lower.slice(0, colonIdx);
}

function getConfiguredAppOrigin(): { host: string; protocol: string } | null {
  const raw = process.env.NEXT_PUBLIC_APP_URL;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return {
      host: parsed.host.toLowerCase(),
      protocol: parsed.protocol,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the browser-facing origin from forwarded/Host headers while strictly
 * enforcing an allowlist (request host, loopback aliases for local dev/E2E, and
 * configured NEXT_PUBLIC_APP_URL) to prevent Host/X-Forwarded-Host open redirects.
 */
export function resolveRequestOrigin(request: {
  headers: { get(name: string): string | null };
  nextUrl: { origin: string; protocol: string; host?: string; hostname?: string };
}): string {
  const forwardedRaw = request.headers.get('x-forwarded-host');
  const forwardedParts = forwardedRaw
    ? forwardedRaw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    : [];
  // Prefer the rightmost proxy-written entry when present; fall back to Host.
  const forwardedHost =
    forwardedParts.length > 0 ? forwardedParts[forwardedParts.length - 1] : undefined;
  const hostHeader = request.headers.get('host')?.trim();
  const candidateHost = forwardedHost || hostHeader;

  if (!candidateHost || !SAFE_HOST_REGEX.test(candidateHost)) {
    return request.nextUrl.origin;
  }

  let nextHost: string;
  let nextHostname: string;
  try {
    const parsedNext = new URL(request.nextUrl.origin);
    nextHost = (request.nextUrl.host ?? parsedNext.host).toLowerCase();
    nextHostname = (request.nextUrl.hostname ?? parsedNext.hostname).toLowerCase();
  } catch {
    return request.nextUrl.origin;
  }

  const candidateLower = candidateHost.toLowerCase();
  const candidateHostname = extractHostname(candidateLower);
  const configuredApp = getConfiguredAppOrigin();

  const matchesRequestHost = candidateLower === nextHost;
  const matchesLoopbackAlias =
    LOOPBACK_HOSTS.has(nextHostname) && LOOPBACK_HOSTS.has(candidateHostname);
  const matchesConfiguredApp =
    configuredApp !== null && candidateLower === configuredApp.host;

  if (!matchesRequestHost && !matchesLoopbackAlias && !matchesConfiguredApp) {
    return request.nextUrl.origin;
  }

  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')
    .pop()
    ?.trim()
    .toLowerCase();

  let protocol: string;
  if (matchesConfiguredApp && configuredApp) {
    protocol = configuredApp.protocol;
  } else if (
    !matchesLoopbackAlias &&
    (forwardedProto === 'https' || forwardedProto === 'http')
  ) {
    protocol = `${forwardedProto}:`;
  } else {
    protocol = request.nextUrl.protocol === 'https:' ? 'https:' : 'http:';
  }

  try {
    return new URL(`${protocol}//${candidateHost}`).origin;
  } catch {
    return request.nextUrl.origin;
  }
}
