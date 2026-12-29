import { NextResponse } from 'next/server';
import { recordActivityEvent } from '@/lib/activity';
import { validatePdfFile } from '@/lib/pdf-validation';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const parsedLength = Number(contentLengthHeader);
      // Allow small multipart envelope overhead above the 10MB file limit
      if (Number.isFinite(parsedLength) && parsedLength > 10 * 1024 * 1024 + 128 * 1024) {
        return NextResponse.json(
          { ok: false, error: 'PDF file must be 10 MB or smaller' },
          { status: 413 },
        );
      }
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Invalid or oversized multipart upload payload' },
        { status: 400 },
      );
    }
    const rawSquadId = formData.get('squadId');
    const fileEntry = formData.get('file');

    const squadParsed = uuidSchema.safeParse(rawSquadId);
    if (!squadParsed.success) {
      return NextResponse.json({ ok: false, error: 'Invalid squadId' }, { status: 400 });
    }
    const squadId = squadParsed.data;

    if (!fileEntry || typeof fileEntry === 'string' || typeof fileEntry.arrayBuffer !== 'function') {
      return NextResponse.json({ ok: false, error: 'PDF file is required' }, { status: 400 });
    }

    const { data: membership, error: memberError } = await supabase
      .from('squad_members')
      .select('id, resume_path')
      .eq('squad_id', squadId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memberError || !membership) {
      return NextResponse.json(
        { ok: false, error: 'You are not a member of this squad' },
        { status: 403 },
      );
    }

    const validation = await validatePdfFile({
      name: fileEntry.name,
      type: fileEntry.type,
      size: fileEntry.size,
      arrayBuffer: () => fileEntry.arrayBuffer(),
    });

    if (!validation.ok) {
      return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
    }

    const previousPath = membership.resume_path;
    const newPath = `${squadId}/${user.id}/resume-${Date.now()}.pdf`;
    const nowIso = new Date().toISOString();

    const { error: uploadError } = await supabase.storage
      .from('resumes')
      .upload(newPath, validation.bytes, {
        contentType: 'application/pdf',
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { ok: false, error: `Storage upload failed: ${uploadError.message}` },
        { status: 500 },
      );
    }

    const { error: updateError } = await supabase
      .from('squad_members')
      .update({
        resume_path: newPath,
        resume_file_name: validation.sanitizedName,
        resume_size_bytes: validation.sizeBytes,
        resume_updated_at: nowIso,
      })
      .eq('squad_id', squadId)
      .eq('user_id', user.id);

    if (updateError) {
      await supabase.storage.from('resumes').remove([newPath]);
      return NextResponse.json(
        { ok: false, error: `Failed to update resume metadata: ${updateError.message}` },
        { status: 500 },
      );
    }

    if (previousPath && previousPath !== newPath) {
      await supabase.storage.from('resumes').remove([previousPath]);
    }

    await recordActivityEvent(supabase, {
      squadId,
      actorId: user.id,
      eventType: 'RESUME_UPLOADED',
      entityType: 'resume',
      entityId: user.id,
      metadata: {
        fileName: validation.sanitizedName,
        sizeBytes: validation.sizeBytes,
        targetPath: `/s/${squadId}/roster?member=${user.id}`,
      },
    });

    return NextResponse.json({
      ok: true,
      resumePath: newPath,
      resumeFileName: validation.sanitizedName,
      resumeSizeBytes: validation.sizeBytes,
      resumeUpdatedAt: nowIso,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected upload error';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
