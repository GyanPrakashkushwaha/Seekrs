import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

const SIGNED_URL_TTL_SECONDS = 120;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const squadParsed = uuidSchema.safeParse(searchParams.get('squadId'));
    const targetParsed = uuidSchema.safeParse(searchParams.get('targetUserId'));

    if (!squadParsed.success || !targetParsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Valid squadId and targetUserId are required' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const squadId = squadParsed.data;
    const targetUserId = targetParsed.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const { data: viewerMember } = await supabase
      .from('squad_members')
      .select('id')
      .eq('squad_id', squadId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!viewerMember) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: not a squad member' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const { data: targetMember, error: targetError } = await supabase
      .from('squad_members')
      .select('resume_path, resume_file_name, resume_size_bytes, resume_updated_at')
      .eq('squad_id', squadId)
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (targetError || !targetMember || !targetMember.resume_path) {
      return NextResponse.json(
        { ok: false, error: 'No resume uploaded for this squad member' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const expectedPrefix = `${squadId}/${targetUserId}/`;
    if (
      !targetMember.resume_path.startsWith(expectedPrefix) ||
      targetMember.resume_path.includes('..')
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden: invalid resume object key' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from('resumes')
      .createSignedUrl(targetMember.resume_path, SIGNED_URL_TTL_SECONDS);

    if (signedError || !signedData?.signedUrl) {
      return NextResponse.json(
        { ok: false, error: signedError?.message ?? 'Failed to generate signed URL' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        signedUrl: signedData.signedUrl,
        fileName: targetMember.resume_file_name ?? 'resume.pdf',
        sizeBytes: targetMember.resume_size_bytes ?? 0,
        updatedAt: targetMember.resume_updated_at ?? new Date().toISOString(),
        expiresInSeconds: SIGNED_URL_TTL_SECONDS,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected signed URL error';
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
