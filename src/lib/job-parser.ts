import type { ParsedJobResult, WorkMode } from '@/types/domain';
import { normalizeJobUrl } from '@/lib/validators/common';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '—',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      const lower = name.toLowerCase();
      return NAMED_ENTITIES[lower] ?? match;
    });
}

function stripHtmlTags(raw: string): string {
  const withoutScripts = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const text = withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(text)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateText(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = decodeHtmlEntities(value).replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

function hasJobPostingType(node: Record<string, unknown>): boolean {
  const rawType = node['@type'];
  const check = (t: unknown): boolean => {
    if (typeof t !== 'string') return false;
    const normalized = t.trim().toLowerCase();
    return (
      normalized === 'jobposting' ||
      normalized === 'https://schema.org/jobposting' ||
      normalized === 'http://schema.org/jobposting'
    );
  };

  if (Array.isArray(rawType)) {
    return rawType.some(check);
  }
  return check(rawType);
}

function findJobPostingNodes(root: unknown): Record<string, unknown>[] {
  const matches: Record<string, unknown>[] = [];
  const queue: unknown[] = [root];
  const visited = new Set<object>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object') continue;
    if (visited.has(current)) continue;
    visited.add(current);

    if (Array.isArray(current)) {
      for (const item of current) {
        queue.push(item);
      }
      continue;
    }

    if (isRecord(current)) {
      if (hasJobPostingType(current)) {
        matches.push(current);
      }
      if (Array.isArray(current['@graph'])) {
        for (const item of current['@graph']) {
          queue.push(item);
        }
      }
      for (const val of Object.values(current)) {
        if (val && typeof val === 'object') {
          queue.push(val);
        }
      }
    }
  }

  return matches;
}

function extractLocationFromJsonLd(rawLocation: unknown): string | undefined {
  const items = Array.isArray(rawLocation) ? rawLocation : [rawLocation];
  const formatted: string[] = [];

  for (const item of items) {
    if (typeof item === 'string') {
      const s = asNonEmptyString(item);
      if (s) formatted.push(s);
      continue;
    }
    if (!isRecord(item)) continue;

    const address = isRecord(item.address) ? item.address : item;
    const parts: string[] = [];
    const locality = asNonEmptyString(address.addressLocality);
    const region = asNonEmptyString(address.addressRegion);
    const countryRaw = address.addressCountry;
    const country = isRecord(countryRaw)
      ? asNonEmptyString(countryRaw.name)
      : asNonEmptyString(countryRaw);

    if (locality) parts.push(locality);
    if (region) parts.push(region);
    if (country && !parts.includes(country)) parts.push(country);

    if (parts.length > 0) {
      formatted.push(parts.join(', '));
    } else {
      const name = asNonEmptyString(item.name);
      if (name) formatted.push(name);
    }
  }

  if (formatted.length === 0) return undefined;
  return Array.from(new Set(formatted)).slice(0, 2).join(' · ');
}

function formatCurrencySymbol(currency: string | undefined): string {
  if (!currency) return '$';
  const upper = currency.trim().toUpperCase();
  if (upper === 'USD') return '$';
  if (upper === 'EUR') return '€';
  if (upper === 'GBP') return '£';
  return `${upper} `;
}

function formatUnitSuffix(unitText: string | undefined): string {
  if (!unitText) return '';
  const upper = unitText.trim().toUpperCase();
  if (upper === 'HOUR' || upper === 'HOURLY') return '/hr';
  if (upper === 'YEAR' || upper === 'YEARLY' || upper === 'ANNUAL') return '/yr';
  if (upper === 'MONTH' || upper === 'MONTHLY') return '/mo';
  if (upper === 'WEEK' || upper === 'WEEKLY') return '/wk';
  return `/${unitText.toLowerCase()}`;
}

function extractCompensationFromJsonLd(rawSalary: unknown): string | undefined {
  if (typeof rawSalary === 'string') {
    return asNonEmptyString(rawSalary);
  }
  if (!isRecord(rawSalary)) return undefined;

  const currency = asNonEmptyString(rawSalary.currency);
  const valNode = isRecord(rawSalary.value) ? rawSalary.value : rawSalary;
  const unitText = asNonEmptyString(valNode.unitText ?? rawSalary.unitText);

  const sym = formatCurrencySymbol(currency);
  const suffix = formatUnitSuffix(unitText);

  const exact = valNode.value;
  const minVal = valNode.minValue;
  const maxVal = valNode.maxValue;

  const formatNum = (n: unknown): string | undefined => {
    if (typeof n === 'number' && Number.isFinite(n)) {
      return n >= 1000 ? n.toLocaleString('en-US') : String(n);
    }
    if (typeof n === 'string') {
      const parsed = Number(n.replace(/,/g, ''));
      if (Number.isFinite(parsed)) {
        return parsed >= 1000 ? parsed.toLocaleString('en-US') : String(parsed);
      }
      return asNonEmptyString(n);
    }
    return undefined;
  };

  const minStr = formatNum(minVal);
  const maxStr = formatNum(maxVal);
  const exactStr = formatNum(exact);

  if (minStr && maxStr) {
    return `${sym}${minStr} – ${sym}${maxStr}${suffix}`;
  }
  if (exactStr) {
    return `${sym}${exactStr}${suffix}`;
  }
  if (minStr) {
    return `${sym}${minStr}+${suffix}`;
  }
  return undefined;
}

function inferWorkMode(text: string): WorkMode | undefined {
  const lower = text.toLowerCase();
  if (/\bremote\b|\btelecommute\b|\bwork from home\b|\bwfh\b/.test(lower)) {
    return 'Remote';
  }
  if (/\bhybrid\b/.test(lower)) {
    return 'Hybrid';
  }
  if (/\bonsite\b|\bon-site\b|\bin[- ]office\b|\bin[- ]person\b/.test(lower)) {
    return 'Onsite';
  }
  return undefined;
}

function parseMetaTags(html: string): Map<string, string> {
  const metaMap = new Map<string, string>();
  const metaRegex = /<meta\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = metaRegex.exec(html)) !== null) {
    const attrsRaw = match[1] ?? '';
    const attrs = new Map<string, string>();
    const attrRegex = /([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let attrMatch: RegExpExecArray | null;

    while ((attrMatch = attrRegex.exec(attrsRaw)) !== null) {
      const key = (attrMatch[1] ?? '').toLowerCase();
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      attrs.set(key, decodeHtmlEntities(value).trim());
    }

    const metaKey = (attrs.get('property') ?? attrs.get('name') ?? '').toLowerCase();
    const content = attrs.get('content');
    if (metaKey && content && !metaMap.has(metaKey)) {
      metaMap.set(metaKey, content);
    }
  }

  return metaMap;
}

function extractHtmlTitle(html: string): string | undefined {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!titleMatch?.[1]) return undefined;
  return asNonEmptyString(stripHtmlTags(titleMatch[1]));
}

function extractJsonLdScripts(html: string): unknown[] {
  const parsedBlocks: unknown[] = [];
  const scriptRegex =
    /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    const rawJson = (match[1] ?? '').trim();
    if (!rawJson) continue;
    try {
      const cleaned = rawJson
        .replace(/^<!--/, '')
        .replace(/-->$/, '')
        .trim();
      parsedBlocks.push(JSON.parse(cleaned));
    } catch {
      // Ignore malformed JSON-LD blocks gracefully
    }
  }

  return parsedBlocks;
}

const GENERIC_ATS_NAMES = new Set([
  'greenhouse',
  'lever',
  'ashby',
  'workday',
  'icims',
  'smartrecruiters',
  'jobvite',
  'linkedin',
  'indeed',
  'glassdoor',
]);

function cleanTitleAndCompany(
  rawTitle: string | undefined,
  siteName: string | undefined,
): { title?: string; company?: string } {
  let title = rawTitle;
  let company =
    siteName && !GENERIC_ATS_NAMES.has(siteName.toLowerCase()) ? siteName : undefined;

  if (!title) {
    return { company };
  }

  // Strip trailing siteName like "Software Engineer | Stripe", "Software Engineer - Stripe", or "Software Engineer at Stripe"
  if (company) {
    const escapedCompany = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const suffixPattern = new RegExp(`(?:\\s*[|\\-–—·]\\s*|\\s+at\\s+)${escapedCompany}$`, 'i');
    title = title.replace(suffixPattern, '').trim();
  }

  // Handle "Role at Company" pattern if company still missing
  if (!company) {
    const atMatch = /^(.+?)\s+at\s+([^|–—-]+?)(?:\s*[|–—-].*)?$/i.exec(title);
    if (atMatch?.[1] && atMatch[2]) {
      const candidateTitle = atMatch[1].trim();
      const candidateCompany = atMatch[2].trim();
      if (candidateTitle.length >= 2 && candidateCompany.length >= 2) {
        title = candidateTitle;
        company = candidateCompany;
      }
    }
  }

  // Handle "Company - Role" or "Role | Company" fallback
  if (!company) {
    const sepParts = title.split(/\s*[|–—]\s*/).map((s) => s.trim()).filter(Boolean);
    if (sepParts.length === 2 && sepParts[0] && sepParts[1]) {
      if (!GENERIC_ATS_NAMES.has(sepParts[1].toLowerCase())) {
        title = sepParts[0];
        company = sepParts[1];
      } else {
        title = sepParts[0];
      }
    }
  }

  return {
    title: title || undefined,
    company: company || undefined,
  };
}

export function parseJobHtml(html: string, url: string): ParsedJobResult {
  const normalizedUrl = normalizeJobUrl(url) ?? url.trim();
  const result: ParsedJobResult = {
    url,
    normalizedUrl,
  };

  // 1. Try JSON-LD schema.org/JobPosting
  const jsonLdBlocks = extractJsonLdScripts(html);
  for (const block of jsonLdBlocks) {
    const postings = findJobPostingNodes(block);
    const posting = postings[0];
    if (!posting) continue;

    const title = asNonEmptyString(posting.title ?? posting.name);
    if (title) {
      result.title = truncateText(title, 160);
    }

    const hiringOrg = posting.hiringOrganization;
    if (typeof hiringOrg === 'string') {
      const comp = asNonEmptyString(hiringOrg);
      if (comp) result.company = truncateText(comp, 120);
    } else if (isRecord(hiringOrg)) {
      const comp = asNonEmptyString(hiringOrg.name);
      if (comp) result.company = truncateText(comp, 120);
    }

    const location = extractLocationFromJsonLd(posting.jobLocation);
    if (location) {
      result.location = truncateText(location, 120);
    }

    const jobLocType = asNonEmptyString(posting.jobLocationType);
    if (jobLocType?.toUpperCase() === 'TELECOMMUTE') {
      result.workMode = 'Remote';
      if (!result.location) {
        const reqLoc = extractLocationFromJsonLd(posting.applicantLocationRequirements);
        result.location = reqLoc ? truncateText(`Remote (${reqLoc})`, 120) : 'Remote';
      }
    }

    const compensation = extractCompensationFromJsonLd(posting.baseSalary);
    if (compensation) {
      result.compensation = truncateText(compensation, 120);
    }

    const validThrough = asNonEmptyString(posting.validThrough);
    if (validThrough) {
      const parsedMs = Date.parse(validThrough);
      if (!Number.isNaN(parsedMs)) {
        result.deadlineAt = new Date(parsedMs).toISOString();
      }
    }

    const rawDesc = asNonEmptyString(posting.description);
    if (rawDesc) {
      const cleanDesc = stripHtmlTags(rawDesc);
      if (cleanDesc) {
        result.notes = truncateText(cleanDesc, 600);
      }
    }

    break;
  }

  // 2. OpenGraph & <meta> / <title> fallback for any missing fields
  const meta = parseMetaTags(html);
  const ogTitle = meta.get('og:title') ?? meta.get('twitter:title') ?? extractHtmlTitle(html);
  const ogSiteName = meta.get('og:site_name');
  const ogDescription =
    meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description');

  const inferred = cleanTitleAndCompany(ogTitle, ogSiteName);
  if (!result.title && inferred.title) {
    result.title = truncateText(inferred.title, 160);
  }
  if (!result.company && inferred.company) {
    result.company = truncateText(inferred.company, 120);
  }
  if (!result.notes && ogDescription) {
    const cleanMetaDesc = stripHtmlTags(ogDescription);
    if (cleanMetaDesc) {
      result.notes = truncateText(cleanMetaDesc, 600);
    }
  }

  // 3. Infer workMode if not yet determined
  if (!result.workMode) {
    const signalText = [result.location, result.title, result.notes].filter(Boolean).join(' ');
    const inferredMode = inferWorkMode(signalText);
    if (inferredMode) {
      result.workMode = inferredMode;
    }
  }

  return result;
}
