import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { parseJobUrlRequestSchema } from '@/lib/validators/job';
import { normalizeJobUrl } from '@/lib/validators/common';
import { ssrfSafeFetch } from '@/lib/ssrf';
import { parseJobHtml } from '@/lib/job-parser';
import type { ParseJobUrlResponse } from '@/types/domain';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        code: 'INVALID_URL',
        fallbackRequired: true,
        message: 'Authentication required.',
        data: null,
      } satisfies ParseJobUrlResponse,
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        code: 'INVALID_URL',
        fallbackRequired: true,
        message: 'Invalid JSON request body.',
        data: null,
      } satisfies ParseJobUrlResponse,
      { status: 400 },
    );
  }

  const parsedInput = parseJobUrlRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    return NextResponse.json(
      {
        ok: false,
        code: 'INVALID_URL',
        fallbackRequired: true,
        message:
          parsedInput.error.issues[0]?.message ??
          'Must be a valid http:// or https:// URL without credentials.',
        data: null,
      } satisfies ParseJobUrlResponse,
      { status: 400 },
    );
  }

  const rawUrl = parsedInput.data.url;
  const normalizedUrl = normalizeJobUrl(rawUrl);

  const fetchResult = await ssrfSafeFetch(rawUrl);
  if (!fetchResult.ok) {
    if (fetchResult.code === 'INVALID_URL' || fetchResult.code === 'SSRF_BLOCKED') {
      return NextResponse.json(
        {
          ok: false,
          code: fetchResult.code,
          fallbackRequired: true,
          message: fetchResult.message,
          data: null,
        } satisfies ParseJobUrlResponse,
        { status: 400 },
      );
    }

    return NextResponse.json(
      {
        ok: false,
        code: fetchResult.code,
        fallbackRequired: true,
        message: fetchResult.message,
        data: {
          url: rawUrl,
          normalizedUrl,
        },
      } satisfies ParseJobUrlResponse,
      { status: 200 },
    );
  }

  const parsedJob = parseJobHtml(fetchResult.body, fetchResult.finalUrl);
  const finalNormalized =
    normalizeJobUrl(fetchResult.finalUrl) ?? normalizedUrl ?? fetchResult.finalUrl;

  return NextResponse.json(
    {
      ok: true,
      code: 'PARSED',
      fallbackRequired: false,
      data: {
        ...parsedJob,
        url: fetchResult.finalUrl,
        normalizedUrl: finalNormalized,
      },
    } satisfies ParseJobUrlResponse,
    { status: 200 },
  );
}
