import 'server-only';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export const DEFAULT_SSRF_TIMEOUT_MS = 5_000;
export const DEFAULT_MAX_BODY_BYTES = 1_048_576; // 1 MB
export const DEFAULT_MAX_REDIRECTS = 3;

export type SsrfErrorCode =
  | 'INVALID_URL'
  | 'SSRF_BLOCKED'
  | 'TOO_MANY_REDIRECTS'
  | 'TIMEOUT'
  | 'BODY_TOO_LARGE'
  | 'FETCH_FAILED';

export interface LookupAddress {
  address: string;
  family: number;
}

export type DnsResolver = (hostname: string) => Promise<LookupAddress[]>;

export interface HttpResponsePayload {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export type SsrfTransport = (params: {
  url: URL;
  addresses: LookupAddress[];
  signal: AbortSignal;
  timeoutMs: number;
  maxBytes: number;
}) => Promise<HttpResponsePayload>;

export interface SsrfFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  resolveDns?: DnsResolver;
  transport?: SsrfTransport;
}

export type SsrfFetchResult =
  | {
      ok: true;
      finalUrl: string;
      statusCode: number;
      contentType: string | null;
      body: string;
    }
  | {
      ok: false;
      code: SsrfErrorCode;
      message: string;
    };

interface Ipv4Cidr {
  network: number;
  mask: number;
}

interface Ipv6Cidr {
  network: bigint;
  prefix: number;
}

function parseIpv4ToUint32(ip: string): number | null {
  if (!net.isIPv4(ip)) {
    return null;
  }
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  let result = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    result = ((result << 8) | octet) >>> 0;
  }
  return result >>> 0;
}

function createIpv4Cidr(cidr: string): Ipv4Cidr {
  const [ipPart, prefixPart] = cidr.split('/');
  if (!ipPart || prefixPart === undefined) {
    throw new Error(`Invalid IPv4 CIDR: ${cidr}`);
  }
  const ipNum = parseIpv4ToUint32(ipPart);
  const prefix = Number(prefixPart);
  if (ipNum === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid IPv4 CIDR: ${cidr}`);
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return {
    network: (ipNum & mask) >>> 0,
    mask,
  };
}

const BLOCKED_IPV4_CIDRS: readonly Ipv4Cidr[] = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '192.168.0.0/16',
  '224.0.0.0/4',
  '240.0.0.0/4',
].map(createIpv4Cidr);

function parseIpv6ToBigInt(rawIp: string): bigint | null {
  const zoneIdx = rawIp.indexOf('%');
  const ip = zoneIdx === -1 ? rawIp : rawIp.slice(0, zoneIdx);
  if (!net.isIPv6(ip)) {
    return null;
  }

  let normalized = ip.toLowerCase();

  // Handle dotted IPv4 suffix (e.g. ::ffff:127.0.0.1 or 64:ff9b::10.0.0.1)
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1) {
    const tail = normalized.slice(lastColon + 1);
    if (tail.includes('.')) {
      const ipv4Num = parseIpv4ToUint32(tail);
      if (ipv4Num === null) {
        return null;
      }
      const hi = ((ipv4Num >>> 16) & 0xffff).toString(16);
      const lo = (ipv4Num & 0xffff).toString(16);
      normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
    }
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  let hextets: string[];
  if (doubleColonParts.length === 2) {
    const leftRaw = doubleColonParts[0] ?? '';
    const rightRaw = doubleColonParts[1] ?? '';
    const left = leftRaw ? leftRaw.split(':') : [];
    const right = rightRaw ? rightRaw.split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 0) {
      return null;
    }
    hextets = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    hextets = normalized.split(':');
  }

  if (hextets.length !== 8) {
    return null;
  }

  let value = 0n;
  for (const h of hextets) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) {
      return null;
    }
    const word = BigInt(parseInt(h, 16));
    value = (value << 16n) | word;
  }

  return value;
}

function createIpv6Cidr(cidr: string): Ipv6Cidr {
  const [ipPart, prefixPart] = cidr.split('/');
  if (!ipPart || prefixPart === undefined) {
    throw new Error(`Invalid IPv6 CIDR: ${cidr}`);
  }
  const ipNum = parseIpv6ToBigInt(ipPart);
  const prefix = Number(prefixPart);
  if (ipNum === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) {
    throw new Error(`Invalid IPv6 CIDR: ${cidr}`);
  }
  return {
    network: ipNum,
    prefix,
  };
}

const BLOCKED_IPV6_CIDRS: readonly Ipv6Cidr[] = [
  '::/128',
  '::1/128',
  '::ffff:0:0/96',
  '::/96',
  '64:ff9b::/96',
  '64:ff9b:1::/48',
  '100::/64',
  '2001:db8::/32',
  'fc00::/7',
  'fe80::/10',
  'ff00::/8',
].map(createIpv6Cidr);

const IPV4_MAPPED_PREFIX = 0x0000_0000_0000_0000_0000_ffffn;

export function isBlockedIpv4Number(ipNum: number): boolean {
  const unsigned = ipNum >>> 0;
  for (const cidr of BLOCKED_IPV4_CIDRS) {
    if (((unsigned & cidr.mask) >>> 0) === cidr.network) {
      return true;
    }
  }
  return false;
}

function matchesIpv6Cidr(ipNum: bigint, cidr: Ipv6Cidr): boolean {
  if (cidr.prefix === 0) return true;
  const shift = BigInt(128 - cidr.prefix);
  return (ipNum >> shift) === (cidr.network >> shift);
}

export function isBlockedIp(rawIp: string): boolean {
  const trimmed = rawIp.trim();
  const bare =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;

  const ipv4Num = parseIpv4ToUint32(bare);
  if (ipv4Num !== null) {
    return isBlockedIpv4Number(ipv4Num);
  }

  const ipv6Num = parseIpv6ToBigInt(bare);
  if (ipv6Num !== null) {
    // Check IPv4-mapped IPv6 lower 32 bits explicitly against full IPv4 blocklist
    if ((ipv6Num >> 32n) === IPV4_MAPPED_PREFIX) {
      const embeddedIpv4 = Number(ipv6Num & 0xffff_ffffn) >>> 0;
      if (isBlockedIpv4Number(embeddedIpv4)) {
        return true;
      }
    }

    for (const cidr of BLOCKED_IPV6_CIDRS) {
      if (matchesIpv6Cidr(ipv6Num, cidr)) {
        return true;
      }
    }

    return false;
  }

  // Fail closed on unparseable IP strings
  return true;
}

function stripHostBrackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

export type UrlValidationResult =
  | { ok: true; url: URL; hostname: string }
  | { ok: false; code: 'INVALID_URL' | 'SSRF_BLOCKED'; message: string };

export function validatePublicHttpUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'URL must be non-empty and at most 2048 characters.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Malformed URL.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'Only http:// and https:// URLs are permitted.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'URLs containing embedded credentials are not permitted.',
    };
  }

  if (parsed.port !== '' && parsed.port !== '80' && parsed.port !== '443') {
    return {
      ok: false,
      code: 'SSRF_BLOCKED',
      message: 'Only standard HTTP (80) and HTTPS (443) ports are permitted.',
    };
  }

  const rawHostname = parsed.hostname.toLowerCase();
  if (!rawHostname) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: 'URL must include a valid hostname.',
    };
  }

  const bareHost = stripHostBrackets(rawHostname);

  // Block all IP literals (IPv4, IPv6, decimal/hex integer forms) before DNS
  if (net.isIP(bareHost) !== 0 || /^\d+$/.test(bareHost) || /^0x[0-9a-f]+$/i.test(bareHost)) {
    return {
      ok: false,
      code: 'SSRF_BLOCKED',
      message: 'Direct IP address URLs are blocked for security.',
    };
  }

  // Block reserved local/internal hostnames before DNS
  const normalizedHost = bareHost.replace(/\.+$/, '');
  if (
    normalizedHost === 'localhost' ||
    normalizedHost.endsWith('.localhost') ||
    normalizedHost.endsWith('.local') ||
    normalizedHost.endsWith('.internal') ||
    normalizedHost.endsWith('.arpa')
  ) {
    return {
      ok: false,
      code: 'SSRF_BLOCKED',
      message: 'Local or internal hostnames are blocked.',
    };
  }

  return {
    ok: true,
    url: parsed,
    hostname: normalizedHost,
  };
}

export async function defaultResolveDns(hostname: string): Promise<LookupAddress[]> {
  const results = await dnsPromises.lookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));
}

class SsrfTransportError extends Error {
  readonly code: SsrfErrorCode;

  constructor(code: SsrfErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function createPinnedLookup(
  expectedHostname: string,
  verifiedAddresses: LookupAddress[],
): net.LookupFunction {
  const primary = verifiedAddresses[0];
  if (!primary) {
    throw new SsrfTransportError('SSRF_BLOCKED', 'No verified IP addresses available.');
  }

  return (hostname, options, callback) => {
    const cleanTarget = stripHostBrackets(hostname.toLowerCase()).replace(/\.+$/, '');
    if (cleanTarget !== expectedHostname) {
      callback(new SsrfTransportError('SSRF_BLOCKED', 'Hostname mismatch during socket lookup.'), '');
      return;
    }

    for (const addr of verifiedAddresses) {
      if (isBlockedIp(addr.address)) {
        callback(new SsrfTransportError('SSRF_BLOCKED', 'Resolved IP address is blocked.'), '');
        return;
      }
    }

    if (options && typeof options === 'object' && options.all) {
      const list: dns.LookupAddress[] = verifiedAddresses.map((entry) => ({
        address: entry.address,
        family: entry.family,
      }));
      callback(null, list);
      return;
    }

    callback(null, primary.address, primary.family);
  };
}

export const defaultSsrfTransport: SsrfTransport = ({
  url,
  addresses,
  signal,
  timeoutMs,
  maxBytes,
}) => {
  return new Promise<HttpResponsePayload>((resolve, reject) => {
    if (signal.aborted) {
      reject(new SsrfTransportError('TIMEOUT', 'Request timed out.'));
      return;
    }

    const expectedHost = stripHostBrackets(url.hostname.toLowerCase()).replace(/\.+$/, '');
    const pinnedLookup = createPinnedLookup(expectedHost, addresses);
    const client = url.protocol === 'https:' ? https : http;

    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = client.request(
      url,
      {
        method: 'GET',
        agent: false,
        lookup: pinnedLookup,
        signal,
        timeout: Math.max(1, timeoutMs),
        headers: {
          'User-Agent': 'SeekrsJobParser/1.0 (+https://seekrs.app)',
          Accept: 'text/html,application/xhtml+xml,application/ld+json;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'identity',
        },
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;

        // For redirects, drain/destroy immediately without reading body
        if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({
              statusCode,
              headers: res.headers,
              body: '',
            });
          }
          return;
        }

        const contentLengthHeader = res.headers['content-length'];
        const rawLength = Array.isArray(contentLengthHeader)
          ? contentLengthHeader[0]
          : contentLengthHeader;
        if (rawLength !== undefined) {
          const parsedLength = Number(rawLength);
          if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
            res.destroy();
            req.destroy();
            finishReject(
              new SsrfTransportError(
                'BODY_TOO_LARGE',
                `Response exceeds maximum allowed size of ${maxBytes} bytes.`,
              ),
            );
            return;
          }
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes > maxBytes) {
            res.destroy();
            req.destroy();
            finishReject(
              new SsrfTransportError(
                'BODY_TOO_LARGE',
                `Response stream exceeded maximum allowed size of ${maxBytes} bytes.`,
              ),
            );
            return;
          }
          chunks.push(buf);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('error', (err) => {
          finishReject(new SsrfTransportError('FETCH_FAILED', err.message));
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new SsrfTransportError('TIMEOUT', 'Upstream request timed out.'));
    });

    req.on('error', (err: unknown) => {
      if (err instanceof SsrfTransportError) {
        finishReject(err);
        return;
      }
      if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        finishReject(new SsrfTransportError('TIMEOUT', 'Request timed out.'));
        return;
      }
      finishReject(
        new SsrfTransportError(
          'FETCH_FAILED',
          err instanceof Error ? err.message : 'Failed to fetch URL.',
        ),
      );
    });

    req.end();
  });
};

export async function ssrfSafeFetch(
  rawUrl: string,
  options: SsrfFetchOptions = {},
): Promise<SsrfFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSRF_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const resolveDns = options.resolveDns ?? defaultResolveDns;
  const transport = options.transport ?? defaultSsrfTransport;

  const controller = new AbortController();
  const startedAt = Date.now();
  const timer = setTimeout(() => {
    controller.abort(new SsrfTransportError('TIMEOUT', 'Request exceeded 5000ms timeout.'));
  }, timeoutMs);

  let currentUrl = rawUrl;
  let redirectsFollowed = 0;

  try {
    while (true) {
      const remainingMs = timeoutMs - (Date.now() - startedAt);
      if (remainingMs <= 0 || controller.signal.aborted) {
        return {
          ok: false,
          code: 'TIMEOUT',
          message: 'Fetching the job posting timed out after 5 seconds.',
        };
      }

      const validation = validatePublicHttpUrl(currentUrl);
      if (!validation.ok) {
        return validation;
      }

      let addresses: LookupAddress[];
      let onAbort: (() => void) | null = null;
      try {
        addresses = await Promise.race([
          resolveDns(validation.hostname),
          new Promise<never>((_, reject) => {
            if (controller.signal.aborted) {
              reject(new SsrfTransportError('TIMEOUT', 'DNS lookup timed out.'));
              return;
            }
            onAbort = () => {
              reject(new SsrfTransportError('TIMEOUT', 'DNS lookup timed out.'));
            };
            controller.signal.addEventListener('abort', onAbort, { once: true });
          }),
        ]);
      } catch (err) {
        if (err instanceof SsrfTransportError && err.code === 'TIMEOUT') {
          return {
            ok: false,
            code: 'TIMEOUT',
            message: 'DNS resolution timed out.',
          };
        }
        return {
          ok: false,
          code: 'FETCH_FAILED',
          message: 'Could not resolve hostname for the provided URL.',
        };
      } finally {
        if (onAbort) {
          controller.signal.removeEventListener('abort', onAbort);
        }
      }

      if (!addresses || addresses.length === 0) {
        return {
          ok: false,
          code: 'FETCH_FAILED',
          message: 'Hostname resolved to no IP addresses.',
        };
      }

      for (const addr of addresses) {
        if (isBlockedIp(addr.address)) {
          return {
            ok: false,
            code: 'SSRF_BLOCKED',
            message: 'Target host resolved to a restricted or private network address.',
          };
        }
      }

      const response = await transport({
        url: validation.url,
        addresses,
        signal: controller.signal,
        timeoutMs: remainingMs,
        maxBytes,
      });

      const status = response.statusCode;
      const rawLocation = response.headers.location;
      const locationHeader = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;

      if (status >= 300 && status < 400 && locationHeader) {
        redirectsFollowed += 1;
        if (redirectsFollowed > maxRedirects) {
          return {
            ok: false,
            code: 'TOO_MANY_REDIRECTS',
            message: `Exceeded maximum of ${maxRedirects} redirects.`,
          };
        }

        try {
          currentUrl = new URL(locationHeader, validation.url).toString();
        } catch {
          return {
            ok: false,
            code: 'INVALID_URL',
            message: 'Upstream returned a malformed redirect location.',
          };
        }
        continue;
      }

      if (status < 200 || status >= 300) {
        return {
          ok: false,
          code: 'FETCH_FAILED',
          message: `Job site responded with HTTP ${status}. Fill in the details manually.`,
        };
      }

      const rawCt = response.headers['content-type'];
      const contentType = Array.isArray(rawCt) ? (rawCt[0] ?? null) : (rawCt ?? null);

      return {
        ok: true,
        finalUrl: validation.url.toString(),
        statusCode: status,
        contentType,
        body: response.body,
      };
    }
  } catch (err) {
    if (err instanceof SsrfTransportError) {
      return {
        ok: false,
        code: err.code,
        message: err.message,
      };
    }
    if (controller.signal.aborted) {
      return {
        ok: false,
        code: 'TIMEOUT',
        message: 'Fetching the job posting timed out after 5 seconds.',
      };
    }
    return {
      ok: false,
      code: 'FETCH_FAILED',
      message: err instanceof Error ? err.message : 'Unable to fetch job posting.',
    };
  } finally {
    clearTimeout(timer);
  }
}
