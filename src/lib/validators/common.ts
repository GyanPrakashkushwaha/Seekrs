import { z } from 'zod';

export const uuidSchema = z.string().uuid('Invalid UUID format');

const ASCII_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(2048, 'URL must be at most 2048 characters')
  .refine(
    (value) => {
      if (ASCII_CONTROL_CHAR_RE.test(value)) {
        return false;
      }
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return false;
        }
        if (parsed.username || parsed.password) {
          return false;
        }
        return Boolean(parsed.hostname);
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid http:// or https:// URL without credentials' },
  );

export const optionalSafeHttpUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) => {
      if (val === null) return true;
      return safeHttpUrlSchema.safeParse(val).success;
    },
    { message: 'Must be a valid http:// or https:// URL without credentials' },
  );

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'source',
  'gh_src',
]);

export function normalizeJobUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();

    const keptParams: Array<[string, string]> = [];
    for (const [k, v] of parsed.searchParams.entries()) {
      const lowerKey = k.toLowerCase();
      if (lowerKey.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        continue;
      }
      keptParams.push([k, v]);
    }
    keptParams.sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    );

    parsed.search = '';
    for (const [k, v] of keptParams) {
      parsed.searchParams.append(k, v);
    }

    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (pathname === '') pathname = '/';
    parsed.pathname = pathname;

    if (pathname === '/' && parsed.search === '') {
      return `${parsed.protocol}//${parsed.host}`;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export const tagsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, 'Tag cannot be empty')
      .max(32, 'Tag must be at most 32 characters'),
  )
  .max(15, 'Maximum 15 tags allowed')
  .transform((tags) => {
    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const tag of tags) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(tag);
      }
    }
    return deduped;
  });
