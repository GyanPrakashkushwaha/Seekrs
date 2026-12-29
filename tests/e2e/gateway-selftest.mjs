import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { tsImport } from 'tsx/esm/api';
import WebSocket from 'ws';

const serverMod = await tsImport('./local-supabase-server.ts', import.meta.url);
const { startLocalSupabaseServer, E2E_PERSONAS } = serverMod;

function base64Url(buf) {
  return buf
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function main() {
  const handle = await startLocalSupabaseServer({
    port: 0,
    applySeedSql: true,
    silent: false,
  });

  try {
    console.log('[selftest] 1. Health & Auth PKCE / Password / Refresh / OTP');
    const healthRes = await fetch(`${handle.gatewayUrl}/health`);
    assert.equal(healthRes.status, 200);

    // PKCE flow
    const verifier = base64Url(crypto.randomBytes(32));
    const challenge = base64Url(
      crypto.createHash('sha256').update(verifier).digest(),
    );
    const authRes = await fetch(
      `${handle.gatewayUrl}/auth/v1/authorize?provider=github&persona=userA&redirect_to=${encodeURIComponent(
        'http://127.0.0.1:3100/auth/callback?next=/squads/new',
      )}&code_challenge=${challenge}&code_challenge_method=S256`,
      { redirect: 'manual' },
    );
    assert.equal(authRes.status, 302);
    const loc = authRes.headers.get('location');
    assert.ok(loc, 'Expected redirect Location header');
    const code = new URL(loc).searchParams.get('code');
    assert.ok(code, 'Expected PKCE code');

    const tokenRes = await fetch(
      `${handle.gatewayUrl}/auth/v1/token?grant_type=pkce`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: handle.anonKey,
        },
        body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
      },
    );
    assert.equal(tokenRes.status, 200);
    const pkceSession = await tokenRes.json();
    assert.equal(pkceSession.user.id, E2E_PERSONAS.userA.id);

    const userRes = await fetch(`${handle.gatewayUrl}/auth/v1/user`, {
      headers: {
        apikey: handle.anonKey,
        Authorization: `Bearer ${pkceSession.access_token}`,
      },
    });
    assert.equal(userRes.status, 200);
    const fetchedUser = await userRes.json();
    assert.equal(fetchedUser.email, E2E_PERSONAS.userA.email);

    // OTP magic link flow
    const otpRes = await fetch(`${handle.gatewayUrl}/auth/v1/otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: handle.anonKey },
      body: JSON.stringify({
        email: E2E_PERSONAS.userB.email,
        options: { emailRedirectTo: 'http://127.0.0.1:3100/auth/callback' },
      }),
    });
    assert.equal(otpRes.status, 200);
    const lastOtpRes = await fetch(
      `${handle.gatewayUrl}/auth/v1/test/last-otp?email=${encodeURIComponent(
        E2E_PERSONAS.userB.email,
      )}`,
    );
    const { verifyUrl } = await lastOtpRes.json();
    assert.ok(verifyUrl, 'Expected OTP verifyUrl');
    const verifyRes = await fetch(verifyUrl, { redirect: 'manual' });
    assert.equal(verifyRes.status, 302);

    console.log('[selftest] 2. Supabase Clients, RPCs & PostgREST Embeds');
    const makeAuthedClient = async (email) => {
      const client = createClient(handle.gatewayUrl, handle.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { transport: WebSocket },
      });
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password: 'e2e-password',
      });
      assert.ifError(error);
      assert.ok(data.session);
      await client.realtime.setAuth(data.session.access_token);
      return { client, user: data.user, session: data.session };
    };

    const anonClient = createClient(handle.gatewayUrl, handle.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { client: clientA } = await makeAuthedClient(E2E_PERSONAS.userA.email);
    const { client: clientB } = await makeAuthedClient(E2E_PERSONAS.userB.email);
    const { client: clientC } = await makeAuthedClient(E2E_PERSONAS.userC.email);

    const { data: squad, error: createErr } = await clientA.rpc(
      'create_squad_with_owner',
      {
        p_name: 'Selftest Alpha',
        p_target_season: 'Summer 2026',
        p_role_focus: 'SWE',
      },
    );
    assert.ifError(createErr);
    assert.ok(squad?.id);

    const { data: preview, error: prevErr } = await anonClient.rpc(
      'get_invite_preview',
      { p_invite_code: squad.invite_code },
    );
    assert.ifError(prevErr);
    assert.equal(preview.length, 1);
    assert.equal(preview[0].name, 'Selftest Alpha');

    const { error: joinErr } = await clientB.rpc('join_squad_by_invite_code', {
      p_invite_code: squad.invite_code,
    });
    assert.ifError(joinErr);

    // PostgREST 1-level FK embed test
    const { data: membersWithProfiles, error: memErr } = await clientA
      .from('squad_members')
      .select('*, profile:profiles(id, display_name)')
      .eq('squad_id', squad.id);
    assert.ifError(memErr);
    assert.equal(membersWithProfiles.length, 2);
    assert.ok(membersWithProfiles[0].profile?.display_name);

    // RLS isolation test for User C
    const { data: outsiderJobs, error: outErr } = await clientC
      .from('jobs')
      .select('*')
      .eq('squad_id', squad.id);
    assert.ifError(outErr);
    assert.equal(outsiderJobs.length, 0);

    // Upsert test
    const { data: postedJob, error: jobErr } = await clientA
      .from('jobs')
      .insert({
        squad_id: squad.id,
        created_by: E2E_PERSONAS.userA.id,
        company: 'SelfTestCorp',
        title: 'Protocol Engineer',
        work_mode: 'Remote',
        tags: ['Go', 'Postgres'],
      })
      .select('*, profiles(display_name)')
      .single();
    assert.ifError(jobErr);
    assert.equal(postedJob.company, 'SelfTestCorp');
    assert.equal(postedJob.profiles.display_name, E2E_PERSONAS.userA.displayName);

    const { error: upsertErr } = await clientB
      .from('job_member_statuses')
      .upsert(
        {
          squad_id: squad.id,
          job_id: postedJob.id,
          user_id: E2E_PERSONAS.userB.id,
          status: 'Offer',
        },
        { onConflict: 'job_id,user_id' },
      );
    assert.ifError(upsertErr);

    console.log('[selftest] 3. Mock Proposal Atomic Quorum RPCs');
    const { data: proposal, error: propErr } = await clientA
      .from('mock_proposals')
      .insert({
        squad_id: squad.id,
        created_by: E2E_PERSONAS.userA.id,
        title: 'Selftest Mock',
        focus_topic: 'System Design',
        interviewer_id: E2E_PERSONAS.userA.id,
        interviewee_id: E2E_PERSONAS.userB.id,
        duration_minutes: 45,
      })
      .select('*')
      .single();
    assert.ifError(propErr);

    const t1 = new Date(Date.now() + 86400000).toISOString();
    const t2 = new Date(Date.now() + 86400000 + 2700000).toISOString();
    const t3 = new Date(Date.now() + 172800000).toISOString();
    const t4 = new Date(Date.now() + 172800000 + 2700000).toISOString();

    const { data: slots, error: slotErr } = await clientA
      .from('mock_slots')
      .insert([
        { squad_id: squad.id, proposal_id: proposal.id, slot_order: 1, starts_at: t1, ends_at: t2 },
        { squad_id: squad.id, proposal_id: proposal.id, slot_order: 2, starts_at: t3, ends_at: t4 },
      ])
      .select('*');
    assert.ifError(slotErr);

    await clientA.rpc('toggle_mock_slot_availability', { p_slot_id: slots[0].id, p_status: 'AVAILABLE' });
    await clientB.rpc('toggle_mock_slot_availability', { p_slot_id: slots[0].id, p_status: 'AVAILABLE' });
    await clientA.rpc('cast_mock_decision', { p_proposal_id: proposal.id, p_decision: 'APPROVE' });
    const { data: lockedProp, error: lockErr } = await clientB.rpc('cast_mock_decision', {
      p_proposal_id: proposal.id,
      p_decision: 'APPROVE',
    });
    assert.ifError(lockErr);
    assert.equal(lockedProp.status, 'LOCKED');
    assert.equal(lockedProp.locked_slot_id, slots[0].id);

    console.log('[selftest] 4. Storage Upload, RLS & Signed URL PDF Delivery');
    const pdfBytes = fs.readFileSync(
      path.resolve(process.cwd(), 'tests/fixtures/sample-resume.pdf'),
    );
    const resumeKey = `${squad.id}/${E2E_PERSONAS.userA.id}/resume.pdf`;
    const { error: uploadErr } = await clientA.storage
      .from('resumes')
      .upload(resumeKey, pdfBytes, { contentType: 'application/pdf', upsert: true });
    assert.ifError(uploadErr);

    const { error: outsiderUploadErr } = await clientC.storage
      .from('resumes')
      .upload(`${squad.id}/${E2E_PERSONAS.userC.id}/evil.pdf`, pdfBytes, {
        contentType: 'application/pdf',
      });
    assert.ok(outsiderUploadErr, 'Outsider storage upload must fail RLS');

    const { data: signedData, error: signErr } = await clientB.storage
      .from('resumes')
      .createSignedUrl(resumeKey, 120);
    assert.ifError(signErr);
    assert.ok(signedData?.signedUrl);

    const pdfFetch = await fetch(signedData.signedUrl);
    assert.equal(pdfFetch.status, 200);
    assert.equal(pdfFetch.headers.get('content-type'), 'application/pdf');
    const fetchedBuf = Buffer.from(await pdfFetch.arrayBuffer());
    assert.equal(fetchedBuf.subarray(0, 5).toString('ascii'), '%PDF-');

    console.log('[selftest] 5. Realtime WebSocket Presence & PG NOTIFY postgres_changes');
    let presenceSynced = false;
    let receivedPgInsert = false;

    const chanB = clientB.channel(`selftest:${squad.id}`, {
      config: { presence: { key: E2E_PERSONAS.userB.id } },
    });
    chanB
      .on('presence', { event: 'sync' }, () => {
        const state = chanB.presenceState();
        if (state[E2E_PERSONAS.userA.id]?.length) {
          presenceSynced = true;
        }
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'jobs',
          filter: `squad_id=eq.${squad.id}`,
        },
        (payload) => {
          if (payload.new?.company === 'RealtimePushCo') {
            receivedPgInsert = true;
          }
        },
      );

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('chanB subscribe timeout')), 5000);
      chanB.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const chanA = clientA.channel(`selftest:${squad.id}`, {
      config: { presence: { key: E2E_PERSONAS.userA.id } },
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('chanA subscribe timeout')), 5000);
      chanA.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(timer);
          await chanA.track({ userId: E2E_PERSONAS.userA.id, activeSection: 'jobs' });
          resolve();
        }
      });
    });

    await clientA.from('jobs').insert({
      squad_id: squad.id,
      created_by: E2E_PERSONAS.userA.id,
      company: 'RealtimePushCo',
      title: 'WS Verified Role',
      work_mode: 'Remote',
    });

    const waitUntil = Date.now() + 5000;
    while ((!presenceSynced || !receivedPgInsert) && Date.now() < waitUntil) {
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(presenceSynced, 'Expected Presence sync from User A to User B');
    assert.ok(receivedPgInsert, 'Expected postgres_changes INSERT for RealtimePushCo');

    await clientA.removeAllChannels();
    await clientB.removeAllChannels();

    console.log('[selftest] 6. Seeded Data (SEEKRS26) Verification');
    const { client: alexClient } = await makeAuthedClient('alex@seed.seekrs.app');
    const { data: seededJobs, error: seedJobsErr } = await alexClient
      .from('jobs')
      .select('id, company')
      .eq('squad_id', '22222222-2222-4222-8222-222222222201');
    assert.ifError(seedJobsErr);
    assert.ok(seededJobs.length >= 10, `Expected >=10 seeded jobs, got ${seededJobs.length}`);

    console.log('[selftest] ALL CHECKS PASSED!');
  } finally {
    await handle.stop();
  }
}

main().catch((err) => {
  console.error('[selftest] FAILED:', err);
  process.exit(1);
});
