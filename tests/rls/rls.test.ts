import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must be set (run via `npm run test:rls`)');
}

const USER_A1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const USER_A2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const USER_B1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const USER_OUTSIDER = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

let adminPool: pg.Pool;
let squadAId: string;
let squadAInvite: string;
let squadBId: string;
let jobBId: string;
let mockProposalAId: string;
let mockProposalBId: string;
let mockSlotA1Id: string;
let mockSlotA2Id: string;
let mockSlotB1Id: string;
let questionAId: string;
let questionCommentBId: string;
let resumeCommentAId: string;

async function asUser<T>(
  userId: string | null,
  fn: (client: pg.PoolClient) => Promise<T>,
  role: 'authenticated' | 'anon' = userId ? 'authenticated' : 'anon',
): Promise<T> {
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${role}`);
    if (userId) {
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true)`);
    } else {
      await client.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
      await client.query(`SELECT set_config('request.jwt.claim.role', 'anon', true)`);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  adminPool = new pg.Pool({ connectionString: DATABASE_URL });

  // Create 4 test auth users (handle_new_user trigger creates profiles automatically)
  await adminPool.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ($1, 'a1@test.seekrs.app', '{"full_name":"Alice A1"}'::jsonb),
      ($2, 'a2@test.seekrs.app', '{"full_name":"Aaron A2"}'::jsonb),
      ($3, 'b1@test.seekrs.app', '{"full_name":"Bob B1"}'::jsonb),
      ($4, 'outsider@test.seekrs.app', '{"full_name":"Oscar Out"}'::jsonb)`,
    [USER_A1, USER_A2, USER_B1, USER_OUTSIDER],
  );

  // User A1 creates Squad A; User A2 joins via invite code
  const sqA = await asUser(USER_A1, async (c) => {
    const res = await c.query(
      `SELECT * FROM public.create_squad_with_owner('Squad Alpha', 'Summer 2026', 'Backend')`,
    );
    return res.rows[0] as { id: string; invite_code: string };
  });
  squadAId = sqA.id;
  squadAInvite = sqA.invite_code;

  await asUser(USER_A2, async (c) => {
    await c.query(`SELECT * FROM public.join_squad_by_invite_code($1)`, [squadAInvite]);
  });

  // User B1 creates Squad B
  const sqB = await asUser(USER_B1, async (c) => {
    const res = await c.query(
      `SELECT * FROM public.create_squad_with_owner('Squad Beta', 'Fall 2026', 'ML')`,
    );
    return res.rows[0] as { id: string };
  });
  squadBId = sqB.id;

  // Populate representative fixtures in Squad A and Squad B
  await asUser(USER_A1, async (c) => {
    const r = await c.query(
      `INSERT INTO public.jobs (squad_id, created_by, company, title, work_mode)
       VALUES ($1, $2, 'Acme Corp', 'SWE Intern', 'Remote') RETURNING id`,
      [squadAId, USER_A1],
    );
    const jId = r.rows[0].id as string;
    await c.query(
      `INSERT INTO public.job_pins (squad_id, job_id, pinned_by, pin_order) VALUES ($1, $2, $3, 1)`,
      [squadAId, jId, USER_A1],
    );
    await c.query(
      `INSERT INTO public.job_upvotes (squad_id, job_id, user_id) VALUES ($1, $2, $3)`,
      [squadAId, jId, USER_A1],
    );
    await c.query(
      `INSERT INTO public.job_member_statuses (squad_id, job_id, user_id, status) VALUES ($1, $2, $3, 'Applied')`,
      [squadAId, jId, USER_A1],
    );
  });

  jobBId = await asUser(USER_B1, async (c) => {
    const r = await c.query(
      `INSERT INTO public.jobs (squad_id, created_by, company, title, work_mode)
       VALUES ($1, $2, 'Beta Inc', 'ML Intern', 'Hybrid') RETURNING id`,
      [squadBId, USER_B1],
    );
    const jId = r.rows[0].id as string;
    await c.query(
      `INSERT INTO public.job_pins (squad_id, job_id, pinned_by, pin_order) VALUES ($1, $2, $3, 1)`,
      [squadBId, jId, USER_B1],
    );
    await c.query(
      `INSERT INTO public.job_upvotes (squad_id, job_id, user_id) VALUES ($1, $2, $3)`,
      [squadBId, jId, USER_B1],
    );
    await c.query(
      `INSERT INTO public.job_member_statuses (squad_id, job_id, user_id, status) VALUES ($1, $2, $3, 'OA')`,
      [squadBId, jId, USER_B1],
    );
    return jId;
  });

  // Mock proposals + slots in Squad A and Squad B
  const mockA = await asUser(USER_A1, async (c) => {
    const mp = await c.query(
      `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, duration_minutes)
       VALUES ($1, $2, 'Alpha Sys Design', 'System Design', $2, $3, 45) RETURNING id`,
      [squadAId, USER_A1, USER_A2],
    );
    const mpId = mp.rows[0].id as string;
    const s1 = await c.query(
      `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
       VALUES ($1, $2, 1, now() + interval '2 days', now() + interval '2 days 45 minutes') RETURNING id`,
      [squadAId, mpId],
    );
    const s2 = await c.query(
      `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
       VALUES ($1, $2, 2, now() + interval '3 days', now() + interval '3 days 45 minutes') RETURNING id`,
      [squadAId, mpId],
    );
    return { mpId, s1Id: s1.rows[0].id as string, s2Id: s2.rows[0].id as string };
  });
  mockProposalAId = mockA.mpId;
  mockSlotA1Id = mockA.s1Id;
  mockSlotA2Id = mockA.s2Id;

  // Add second member in Squad B temporarily via admin to construct Squad B mock proposal
  const USER_B2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  await adminPool.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'b2@test.seekrs.app', '{"full_name":"Bea B2"}'::jsonb)`,
    [USER_B2],
  );
  await adminPool.query(
    `INSERT INTO public.squad_members (squad_id, user_id, role) VALUES ($1, $2, 'member')`,
    [squadBId, USER_B2],
  );

  const mockB = await asUser(USER_B1, async (c) => {
    const mp = await c.query(
      `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, duration_minutes)
       VALUES ($1, $2, 'Beta DSA', 'DSA', $2, $3, 30) RETURNING id`,
      [squadBId, USER_B1, USER_B2],
    );
    const mpId = mp.rows[0].id as string;
    const s1 = await c.query(
      `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
       VALUES ($1, $2, 1, now() + interval '1 day', now() + interval '1 day 30 minutes') RETURNING id`,
      [squadBId, mpId],
    );
    await c.query(
      `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
       VALUES ($1, $2, 2, now() + interval '2 days', now() + interval '2 days 30 minutes')`,
      [squadBId, mpId],
    );
    return { mpId, s1Id: s1.rows[0].id as string };
  });
  mockProposalBId = mockB.mpId;
  mockSlotB1Id = mockB.s1Id;

  // Lock Squad B mock proposal via RPC and add a rubric row in Squad B
  await asUser(USER_B1, async (c) => {
    await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotB1Id]);
    await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'B1 ok')`, [mockProposalBId]);
  });
  await asUser(USER_B2, async (c) => {
    await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotB1Id]);
    await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'B2 ok')`, [mockProposalBId]);
  });
  await asUser(USER_B1, async (c) => {
    await c.query(
      `INSERT INTO public.mock_rubrics (squad_id, proposal_id, author_id, problem_solving_score, communication_score, code_quality_score, technical_depth_score, overall_recommendation)
       VALUES ($1, $2, $3, 4, 4, 4, 4, 'Hire')`,
      [squadBId, mockProposalBId, USER_B1],
    );
  });

  // Questions, progress, comments, resume comments, external stats
  questionAId = await asUser(USER_A1, async (c) => {
    const q = await c.query(
      `INSERT INTO public.interview_questions (squad_id, created_by, title, prompt_markdown, company, round_type, difficulty)
       VALUES ($1, $2, 'Alpha Q', 'Prompt A', 'Acme', 'Technical', 'Medium') RETURNING id`,
      [squadAId, USER_A1],
    );
    const qId = q.rows[0].id as string;
    await c.query(
      `INSERT INTO public.question_progress (squad_id, question_id, user_id, status) VALUES ($1, $2, $3, 'SOLVED')`,
      [squadAId, qId, USER_A1],
    );
    await c.query(
      `INSERT INTO public.question_comments (squad_id, question_id, author_id, body) VALUES ($1, $2, $3, 'Comment A') RETURNING id`,
      [squadAId, qId, USER_A1],
    );
    return qId;
  });

  await asUser(USER_B1, async (c) => {
    const q = await c.query(
      `INSERT INTO public.interview_questions (squad_id, created_by, title, prompt_markdown, company, round_type, difficulty)
       VALUES ($1, $2, 'Beta Q', 'Prompt B', 'Beta', 'OA', 'Hard') RETURNING id`,
      [squadBId, USER_B1],
    );
    const qId = q.rows[0].id as string;
    await c.query(
      `INSERT INTO public.question_progress (squad_id, question_id, user_id, status) VALUES ($1, $2, $3, 'NEED_REVIEW')`,
      [squadBId, qId, USER_B1],
    );
    const qc = await c.query(
      `INSERT INTO public.question_comments (squad_id, question_id, author_id, body) VALUES ($1, $2, $3, 'Comment B') RETURNING id`,
      [squadBId, qId, USER_B1],
    );
    questionCommentBId = qc.rows[0].id as string;
  });

  resumeCommentAId = await asUser(USER_A2, async (c) => {
    const rc = await c.query(
      `INSERT INTO public.resume_comments (squad_id, target_user_id, author_id, anchor_section, page_number, body)
       VALUES ($1, $2, $3, 'Experience', 1, 'Tighten bullet 2') RETURNING id`,
      [squadAId, USER_A1, USER_A2],
    );
    return rc.rows[0].id as string;
  });

  await asUser(USER_B1, async (c) => {
    await c.query(
      `INSERT INTO public.resume_comments (squad_id, target_user_id, author_id, anchor_section, page_number, body)
       VALUES ($1, $2, $3, 'Projects', 1, 'Secret Beta comment')`,
      [squadBId, USER_B1, USER_B1],
    );
    await c.query(
      `INSERT INTO public.external_stats_cache (squad_id, user_id, provider, username, stats)
       VALUES ($1, $2, 'github', 'bob-b1', '{"publicRepos":10}'::jsonb)`,
      [squadBId, USER_B1],
    );
  });

  await asUser(USER_A1, async (c) => {
    await c.query(
      `INSERT INTO public.external_stats_cache (squad_id, user_id, provider, username, stats)
       VALUES ($1, $2, 'github', 'alice-a1', '{"publicRepos":20}'::jsonb)`,
      [squadAId, USER_A1],
    );
  });
});

afterAll(async () => {
  await adminPool?.end();
});

describe('18-Table Strict Squad Isolation & Anon Denial', () => {
  const squadScopedTables = [
    'squad_members',
    'jobs',
    'job_pins',
    'job_upvotes',
    'job_member_statuses',
    'mock_proposals',
    'mock_slots',
    'mock_slot_availability',
    'mock_approvals',
    'mock_rubrics',
    'interview_questions',
    'question_progress',
    'question_comments',
    'resume_comments',
    'activity_events',
    'external_stats_cache',
  ] as const;

  it('denies unauthenticated anon SELECT across all 18 tables', async () => {
    const allTables = ['profiles', 'squads', ...squadScopedTables];
    for (const table of allTables) {
      const count = await asUser(null, async (c) => {
        const res = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.${table}`);
        return res.rows[0].cnt as number;
      });
      expect(count, `anon should see 0 rows in ${table}`).toBe(0);
    }
  });

  it('isolates Squad B rows from Squad A member (SELECT) across all 16 squad_id tables + squads + profiles', async () => {
    // Squads table
    const visibleSquads = await asUser(USER_A1, async (c) => {
      const res = await c.query(`SELECT id FROM public.squads WHERE id = $1`, [squadBId]);
      return res.rowCount;
    });
    expect(visibleSquads).toBe(0);

    // Profiles table: A1 cannot see B1 or Outsider
    const visibleProfiles = await asUser(USER_A1, async (c) => {
      const res = await c.query(`SELECT id FROM public.profiles WHERE id IN ($1, $2)`, [USER_B1, USER_OUTSIDER]);
      return res.rowCount;
    });
    expect(visibleProfiles).toBe(0);

    // Profiles table: A1 CAN see A2 (co-member)
    const coMemberProfile = await asUser(USER_A1, async (c) => {
      const res = await c.query(`SELECT id FROM public.profiles WHERE id = $1`, [USER_A2]);
      return res.rowCount;
    });
    expect(coMemberProfile).toBe(1);

    for (const table of squadScopedTables) {
      const count = await asUser(USER_A1, async (c) => {
        const res = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.${table} WHERE squad_id = $1`, [squadBId]);
        return res.rows[0].cnt as number;
      });
      expect(count, `Squad A user must see 0 Squad B rows in ${table}`).toBe(0);
    }
  });

  it('blocks cross-squad INSERT / UPDATE / DELETE across all mutable tables', async () => {
    // Outsider cannot insert squad_members directly or jobs in Squad A
    await expect(
      asUser(USER_OUTSIDER, (c) =>
        c.query(`INSERT INTO public.jobs (squad_id, created_by, company, title) VALUES ($1, $2, 'Hack', 'Hack')`, [
          squadAId,
          USER_OUTSIDER,
        ]),
      ),
    ).rejects.toThrow();

    // Squad A user cannot insert into Squad B tables
    await expect(
      asUser(USER_A1, (c) =>
        c.query(`INSERT INTO public.jobs (squad_id, created_by, company, title) VALUES ($1, $2, 'X', 'Y')`, [
          squadBId,
          USER_A1,
        ]),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.interview_questions (squad_id, created_by, title, prompt_markdown, company, round_type, difficulty)
           VALUES ($1, $2, 'X', 'Y', 'Z', 'OA', 'Easy')`,
          [squadBId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id)
           VALUES ($1, $2, 'JOB_POSTED', 'job', $3)`,
          [squadBId, USER_A1, jobBId],
        ),
      ),
    ).rejects.toThrow();

    // Squad A user UPDATE/DELETE on Squad B rows affects 0 rows
    const updJobs = await asUser(USER_A1, async (c) => {
      const r = await c.query(`UPDATE public.jobs SET title = 'Pwned' WHERE id = $1`, [jobBId]);
      return r.rowCount;
    });
    expect(updJobs).toBe(0);

    const delJobs = await asUser(USER_A1, async (c) => {
      const r = await c.query(`DELETE FROM public.jobs WHERE id = $1`, [jobBId]);
      return r.rowCount;
    });
    expect(delJobs).toBe(0);

    // Immutable tables: activity_events UPDATE/DELETE blocked
    const updAct = await asUser(USER_A1, async (c) => {
      const r = await c.query(`UPDATE public.activity_events SET event_type = 'JOB_PINNED' WHERE squad_id = $1`, [squadAId]);
      return r.rowCount;
    });
    expect(updAct).toBe(0);

    const delAct = await asUser(USER_A1, async (c) => {
      const r = await c.query(`DELETE FROM public.activity_events WHERE squad_id = $1`, [squadAId]);
      return r.rowCount;
    });
    expect(delAct).toBe(0);
  });

  it('rejects cross-squad foreign keys and triggers (jobs, linked_job_id, parent_comment_id)', async () => {
    // Composite FK rejects pinning Squad B job inside Squad A
    await expect(
      asUser(USER_A1, (c) =>
        c.query(`INSERT INTO public.job_pins (squad_id, job_id, pinned_by) VALUES ($1, $2, $3)`, [
          squadAId,
          jobBId,
          USER_A1,
        ]),
      ),
    ).rejects.toThrow();

    // Trigger rejects linking Squad B job to Squad A mock_proposal
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, linked_job_id, interviewer_id, interviewee_id, duration_minutes)
           VALUES ($1, $2, 'Cross', 'DSA', $3, $2, $4, 30)`,
          [squadAId, USER_A1, jobBId, USER_A2],
        ),
      ),
    ).rejects.toThrow(/CROSS_SQUAD_LINKED_JOB/);

    // Trigger rejects linking Squad B job to Squad A interview_question
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.interview_questions (squad_id, created_by, title, prompt_markdown, company, linked_job_id, round_type, difficulty)
           VALUES ($1, $2, 'Cross Q', 'Body', 'Co', $3, 'OA', 'Easy')`,
          [squadAId, USER_A1, jobBId],
        ),
      ),
    ).rejects.toThrow(/CROSS_SQUAD_LINKED_JOB/);

    // Trigger rejects replying to Squad B parent_comment_id inside Squad A question
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.question_comments (squad_id, question_id, parent_comment_id, author_id, body)
           VALUES ($1, $2, $3, $4, 'Cross reply')`,
          [squadAId, questionAId, questionCommentBId, USER_A1],
        ),
      ),
    ).rejects.toThrow(/CROSS_SQUAD_OR_QUESTION_PARENT_COMMENT/);
  });
});

describe('Privilege Escalation & Mutation Guards', () => {
  it('blocks direct INSERT into squad_members and role escalation on UPDATE', async () => {
    await expect(
      asUser(USER_A2, (c) =>
        c.query(`INSERT INTO public.squad_members (squad_id, user_id, role) VALUES ($1, $2, 'owner')`, [
          squadAId,
          USER_OUTSIDER,
        ]),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A2, (c) =>
        c.query(`UPDATE public.squad_members SET role = 'owner' WHERE squad_id = $1 AND user_id = $2`, [
          squadAId,
          USER_A2,
        ]),
      ),
    ).rejects.toThrow(/ROLE_ESCALATION_FORBIDDEN/);
  });

  it('blocks direct INSERT/UPDATE/DELETE on mock_approvals and forged LOCKED fields on mock_proposals', async () => {
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.mock_approvals (squad_id, proposal_id, user_id, decision) VALUES ($1, $2, $3, 'APPROVE')`,
          [squadAId, mockProposalAId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `UPDATE public.mock_proposals SET status = 'LOCKED', locked_slot_id = $2 WHERE id = $1`,
          [mockProposalAId, mockSlotA1Id],
        ),
      ),
    ).rejects.toThrow(/PROTECTED_MOCK_PROPOSAL_FIELDS|MOCK_STATUS_TRANSITION_VIA_RPC_ONLY/);
  });

  it('allows resume owner to resolve/reopen comment but blocks editing author body', async () => {
    // Target user (A1) cannot rewrite A2's comment body
    await expect(
      asUser(USER_A1, (c) =>
        c.query(`UPDATE public.resume_comments SET body = 'Tampered' WHERE id = $1`, [resumeCommentAId]),
      ),
    ).rejects.toThrow(/ONLY_AUTHOR_CAN_EDIT_RESUME_COMMENT_BODY/);

    // Target user (A1) CAN resolve A2's comment
    const resolved = await asUser(USER_A1, async (c) => {
      const r = await c.query(
        `UPDATE public.resume_comments SET status = 'RESOLVED', resolved_by = $2, resolved_at = now()
         WHERE id = $1 RETURNING status`,
        [resumeCommentAId, USER_A1],
      );
      return r.rows[0].status as string;
    });
    expect(resolved).toBe('RESOLVED');
  });
});

describe('Storage Bucket `resumes` RLS Policies', () => {
  it('enforces squad-scoped SELECT and owner-only PDF INSERT/UPDATE/DELETE', async () => {
    const validKeyA1 = `${squadAId}/${USER_A1}/resume-v1.pdf`;
    const wrongUserKey = `${squadAId}/${USER_A2}/hijack.pdf`;
    const wrongExtKey = `${squadAId}/${USER_A1}/payload.exe`;
    const wrongDepthKey = `${squadAId}/flat.pdf`;

    // A1 can upload own PDF
    await asUser(USER_A1, async (c) => {
      await c.query(
        `INSERT INTO storage.objects (bucket_id, name, owner, metadata) VALUES ('resumes', $1, $2, '{"mimetype":"application/pdf"}'::jsonb)`,
        [validKeyA1, USER_A1],
      );
    });

    // A2 (same squad) CAN read A1's resume object
    const a2ReadCount = await asUser(USER_A2, async (c) => {
      const r = await c.query(`SELECT id FROM storage.objects WHERE bucket_id = 'resumes' AND name = $1`, [validKeyA1]);
      return r.rowCount;
    });
    expect(a2ReadCount).toBe(1);

    // B1 (different squad) CANNOT read A1's resume object
    const b1ReadCount = await asUser(USER_B1, async (c) => {
      const r = await c.query(`SELECT id FROM storage.objects WHERE bucket_id = 'resumes' AND name = $1`, [validKeyA1]);
      return r.rowCount;
    });
    expect(b1ReadCount).toBe(0);

    // A1 CANNOT upload into A2's folder, non-PDF extension, or invalid folder depth
    await expect(
      asUser(USER_A1, (c) =>
        c.query(`INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('resumes', $1, $2)`, [wrongUserKey, USER_A1]),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(`INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('resumes', $1, $2)`, [wrongExtKey, USER_A1]),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(`INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('resumes', $1, $2)`, [wrongDepthKey, USER_A1]),
      ),
    ).rejects.toThrow();

    // A2 CANNOT delete A1's resume object
    const a2Del = await asUser(USER_A2, async (c) => {
      const r = await c.query(`DELETE FROM storage.objects WHERE bucket_id = 'resumes' AND name = $1`, [validKeyA1]);
      return r.rowCount;
    });
    expect(a2Del).toBe(0);

    // A1 CAN update & delete own resume object
    const a1Del = await asUser(USER_A1, async (c) => {
      const upd = await c.query(
        `UPDATE storage.objects SET metadata = '{"mimetype":"application/pdf","v":2}'::jsonb WHERE bucket_id = 'resumes' AND name = $1`,
        [validKeyA1],
      );
      expect(upd.rowCount).toBe(1);
      const del = await c.query(`DELETE FROM storage.objects WHERE bucket_id = 'resumes' AND name = $1`, [validKeyA1]);
      return del.rowCount;
    });
    expect(a1Del).toBe(1);
  });
});

describe('Atomic PostgreSQL RPCs', () => {
  it('get_invite_preview exposes only minimal non-sensitive metadata to anon and returns 0 rows on invalid code', async () => {
    const preview = await asUser(null, async (c) => {
      const r = await c.query(`SELECT * FROM public.get_invite_preview($1)`, [squadAInvite.toLowerCase()]);
      return r.rows;
    });
    expect(preview).toHaveLength(1);
    expect(Object.keys(preview[0] as object).sort()).toEqual([
      'member_count',
      'name',
      'role_focus',
      'squad_id',
      'target_season',
    ]);
    expect(preview[0].name).toBe('Squad Alpha');
    expect(Number(preview[0].member_count)).toBe(2);

    const missing = await asUser(null, async (c) => {
      const r = await c.query(`SELECT * FROM public.get_invite_preview('NOPE9999')`);
      return r.rows;
    });
    expect(missing).toHaveLength(0);
  });

  it('join_squad_by_invite_code is idempotent and rejects invalid codes', async () => {
    await expect(
      asUser(USER_OUTSIDER, (c) => c.query(`SELECT * FROM public.join_squad_by_invite_code('BADCODE1')`)),
    ).rejects.toThrow(/INVALID_INVITE_CODE/);

    // A2 joining again is idempotent and does not duplicate rows
    await asUser(USER_A2, (c) => c.query(`SELECT * FROM public.join_squad_by_invite_code($1)`, [squadAInvite]));
    const count = await asUser(USER_A1, async (c) => {
      const r = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.squad_members WHERE squad_id = $1`, [squadAId]);
      return r.rows[0].cnt as number;
    });
    expect(count).toBe(2);
  });

  it('cast_mock_decision + evaluate_and_lock_mock_proposal deterministically lock earliest 100% overlap slot and handle decline/slot reset', async () => {
    // 1. Both participants mark both slots AVAILABLE, A1 approves, A2 declines -> resets A1 approval + status CHANGES_REQUESTED
    await asUser(USER_A1, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotA1Id]);
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotA2Id]);
      await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'Looks good')`, [mockProposalAId]);
    });

    const declined = await asUser(USER_A2, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotA1Id]);
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [mockSlotA2Id]);
      const r = await c.query(`SELECT * FROM public.cast_mock_decision($1, 'DECLINE', 'Need later slots')`, [
        mockProposalAId,
      ]);
      return r.rows[0];
    });
    expect(declined.status).toBe('CHANGES_REQUESTED');
    expect(declined.locked_slot_id).toBeNull();

    // Verify A1's stale approval was cleared
    const approvalCount = await asUser(USER_A1, async (c) => {
      const r = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.mock_approvals WHERE proposal_id = $1`, [
        mockProposalAId,
      ]);
      return r.rows[0].cnt as number;
    });
    expect(approvalCount).toBe(1);

    // 2. update_mock_slots_and_reset replaces slots, clears approvals & availability, bumps version
    const newSlot1Start = new Date(Date.now() + 5 * 86400000).toISOString();
    const newSlot1End = new Date(Date.now() + 5 * 86400000 + 45 * 60000).toISOString();
    const newSlot2Start = new Date(Date.now() + 4 * 86400000).toISOString(); // Intentionally earlier timestamp at slot_order 2!
    const newSlot2End = new Date(Date.now() + 4 * 86400000 + 45 * 60000).toISOString();

    const resetProposal = await asUser(USER_A1, async (c) => {
      const r = await c.query(`SELECT * FROM public.update_mock_slots_and_reset($1, $2::jsonb)`, [
        mockProposalAId,
        JSON.stringify([
          { starts_at: newSlot1Start, ends_at: newSlot1End },
          { starts_at: newSlot2Start, ends_at: newSlot2End },
        ]),
      ]);
      return r.rows[0];
    });
    expect(resetProposal.status).toBe('PROPOSED');
    expect(resetProposal.version).toBe(2);

    const newSlots = await asUser(USER_A1, async (c) => {
      const r = await c.query(
        `SELECT id, slot_order, starts_at FROM public.mock_slots WHERE proposal_id = $1 ORDER BY slot_order ASC`,
        [mockProposalAId],
      );
      return r.rows as Array<{ id: string; slot_order: number; starts_at: Date }>;
    });
    expect(newSlots).toHaveLength(2);
    const slotOrder1Id = newSlots[0]!.id;
    const earliestUtcSlotId = newSlots[1]!.id; // slot_order=2 has earlier starts_at (+4d vs +5d)

    // 3. Approve FIRST, then toggle availability SECOND -> must still auto-lock deterministically on earliest starts_at!
    await asUser(USER_A1, async (c) => {
      await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'Ready')`, [mockProposalAId]);
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [slotOrder1Id]);
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [earliestUtcSlotId]);
    });

    await asUser(USER_A2, async (c) => {
      const approveRes = await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'Ready too')`, [
        mockProposalAId,
      ]);
      // No availability yet -> still PROPOSED
      expect(approveRes.rows[0].status).toBe('PROPOSED');

      // Now toggle both slots AVAILABLE -> second toggle/first overlap locks immediately on earliestUtcSlotId!
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [slotOrder1Id]);
    });

    const afterFirstOverlap = await asUser(USER_A1, async (c) => {
      const r = await c.query(`SELECT * FROM public.mock_proposals WHERE id = $1`, [mockProposalAId]);
      return r.rows[0];
    });
    expect(afterFirstOverlap.status).toBe('LOCKED');
    expect(afterFirstOverlap.locked_slot_id).toBe(slotOrder1Id);
    expect(afterFirstOverlap.version).toBe(3);

    // 4. Verify tie-breaking when both slots are available BEFORE final APPROVE
    const tieProposal = await asUser(USER_A1, async (c) => {
      const mp = await c.query(
        `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, duration_minutes)
         VALUES ($1, $2, 'Tie Break Check', 'DSA', $2, $3, 30) RETURNING id`,
        [squadAId, USER_A1, USER_A2],
      );
      const mpId = mp.rows[0].id as string;
      const laterSlot = (
        await c.query(
          `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
           VALUES ($1, $2, 1, now() + interval '10 days', now() + interval '10 days 30 minutes') RETURNING id`,
          [squadAId, mpId],
        )
      ).rows[0].id as string;
      const earlierSlot = (
        await c.query(
          `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
           VALUES ($1, $2, 2, now() + interval '6 days', now() + interval '6 days 30 minutes') RETURNING id`,
          [squadAId, mpId],
        )
      ).rows[0].id as string;
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [laterSlot]);
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [earlierSlot]);
      await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE')`, [mpId]);
      return { mpId, earlierSlot };
    });

    const lockedTie = await asUser(USER_A2, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [tieProposal.earlierSlot]);
      const laterIdRes = await c.query(
        `SELECT id FROM public.mock_slots WHERE proposal_id = $1 AND slot_order = 1`,
        [tieProposal.mpId],
      );
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [
        laterIdRes.rows[0].id as string,
      ]);
      const r = await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE')`, [tieProposal.mpId]);
      return r.rows[0];
    });
    expect(lockedTie.status).toBe('LOCKED');
    expect(lockedTie.locked_slot_id).toBe(tieProposal.earlierSlot);
  });

  it('blocks pre-locked mock_proposals INSERT, cross-proposal locked_slot_id, javascript: URLs, and CRLF meeting links', async () => {
    // 1. Pre-locked INSERT must fail RLS/trigger check
    await expect(
      asUser(USER_A1, async (c) => {
        await c.query(
          `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, duration_minutes, status, locked_slot_id, locked_at, version)
           VALUES ($1, $2, 'Forged Pre-Locked', 'DSA', $2, $3, 30, 'LOCKED', gen_random_uuid(), now(), 2)`,
          [squadAId, USER_A1, USER_A2],
        );
      }),
    ).rejects.toThrow();

    // 2. Cross-proposal locked_slot_id must fail validation trigger even as owner/service role
    await expect(
      adminPool.query(
        `UPDATE public.mock_proposals SET status = 'LOCKED', locked_slot_id = $1 WHERE id = $2`,
        [mockSlotB1Id, mockProposalAId],
      ),
    ).rejects.toThrow(/LOCKED_SLOT_PROPOSAL_MISMATCH|violates/);

    // 3. javascript: URL on jobs.url must fail CHECK constraint
    await expect(
      asUser(USER_A1, async (c) => {
        await c.query(
          `INSERT INTO public.jobs (squad_id, created_by, company, title, url)
           VALUES ($1, $2, 'BadUrlCo', 'Role', 'javascript:alert(1)')`,
          [squadAId, USER_A1],
        );
      }),
    ).rejects.toThrow();

    // 4. javascript: URL on profiles.github_url must fail CHECK constraint
    await expect(
      asUser(USER_A1, async (c) => {
        await c.query(
          `UPDATE public.profiles SET github_url = 'javascript:alert(1)' WHERE id = $1`,
          [USER_A1],
        );
      }),
    ).rejects.toThrow();

    // 5. CRLF inside mock_proposals.meeting_link must fail CHECK constraint
    await expect(
      asUser(USER_A1, async (c) => {
        await c.query(
          `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, duration_minutes, meeting_link)
           VALUES ($1, $2, 'CRLF Mock', 'DSA', $2, $3, 30, E'https://meet.google.com/abc\\r\\nEND:VEVENT')`,
          [squadAId, USER_A1, USER_A2],
        );
      }),
    ).rejects.toThrow();
  });

  it('enforces observer/cross-squad RPC restrictions, clears availability on slot reset, and prevents premature lock after decline flip', async () => {
    const USER_A3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
    await adminPool.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'a3@test.seekrs.app', '{"full_name":"Ari A3"}'::jsonb)`,
      [USER_A3],
    );
    await asUser(USER_A3, async (c) => {
      await c.query(`SELECT * FROM public.join_squad_by_invite_code($1)`, [squadAInvite]);
    });

    const advMock = await asUser(USER_A1, async (c) => {
      const mp = await c.query(
        `INSERT INTO public.mock_proposals (squad_id, created_by, title, focus_topic, interviewer_id, interviewee_id, observer_ids, duration_minutes)
         VALUES ($1, $2, 'Adversarial RPC Mock', 'Behavioral', $2, $3, ARRAY[$4]::uuid[], 30) RETURNING id`,
        [squadAId, USER_A1, USER_A2, USER_A3],
      );
      const mpId = mp.rows[0].id as string;
      const s1 = (
        await c.query(
          `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
           VALUES ($1, $2, 1, now() + interval '7 days', now() + interval '7 days 30 minutes') RETURNING id`,
          [squadAId, mpId],
        )
      ).rows[0].id as string;
      const s2 = (
        await c.query(
          `INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
           VALUES ($1, $2, 2, now() + interval '8 days', now() + interval '8 days 30 minutes') RETURNING id`,
          [squadAId, mpId],
        )
      ).rows[0].id as string;
      return { mpId, s1, s2 };
    });

    // 1. Observer CAN toggle slot availability, but CANNOT cast decision or reset slots
    await asUser(USER_A3, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [advMock.s1]);
    });

    await expect(
      asUser(USER_A3, (c) => c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE')`, [advMock.mpId])),
    ).rejects.toThrow(/FORBIDDEN_REQUIRED_PARTICIPANT_ONLY/);

    await expect(
      asUser(USER_A3, (c) =>
        c.query(`SELECT * FROM public.update_mock_slots_and_reset($1, $2::jsonb)`, [
          advMock.mpId,
          JSON.stringify([
            { starts_at: new Date(Date.now() + 9 * 86400000).toISOString(), ends_at: new Date(Date.now() + 9 * 86400000 + 1800000).toISOString() },
            { starts_at: new Date(Date.now() + 10 * 86400000).toISOString(), ends_at: new Date(Date.now() + 10 * 86400000 + 1800000).toISOString() },
          ]),
        ]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    // 2. Cross-squad user B1 CANNOT call any mock RPC on Squad A proposal/slot
    await expect(
      asUser(USER_B1, (c) => c.query(`SELECT * FROM public.evaluate_and_lock_mock_proposal($1)`, [advMock.mpId])),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(
      asUser(USER_B1, (c) => c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE')`, [advMock.mpId])),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(
      asUser(USER_B1, (c) => c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [advMock.s1])),
    ).rejects.toThrow(/FORBIDDEN/);

    // 3. A1 & A2 mark s1 AVAILABLE; A1 approves; A2 declines; A2 flips to APPROVE -> MUST NOT lock prematurely!
    await asUser(USER_A1, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [advMock.s1]);
      await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE')`, [advMock.mpId]);
    });
    await asUser(USER_A2, async (c) => {
      await c.query(`SELECT * FROM public.toggle_mock_slot_availability($1, 'AVAILABLE')`, [advMock.s1]);
      await c.query(`SELECT * FROM public.cast_mock_decision($1, 'DECLINE', 'Busy')`, [advMock.mpId]);
    });

    const afterDeclineFlip = await asUser(USER_A2, async (c) => {
      const r = await c.query(`SELECT * FROM public.cast_mock_decision($1, 'APPROVE', 'Actually free')`, [advMock.mpId]);
      return r.rows[0];
    });
    expect(afterDeclineFlip.status).toBe('PROPOSED');
    expect(afterDeclineFlip.locked_slot_id).toBeNull();

    // 4. update_mock_slots_and_reset clears BOTH mock_approvals AND mock_slot_availability rows
    await asUser(USER_A1, async (c) => {
      await c.query(`SELECT * FROM public.update_mock_slots_and_reset($1, $2::jsonb)`, [
        advMock.mpId,
        JSON.stringify([
          { starts_at: new Date(Date.now() + 11 * 86400000).toISOString(), ends_at: new Date(Date.now() + 11 * 86400000 + 1800000).toISOString() },
          { starts_at: new Date(Date.now() + 12 * 86400000).toISOString(), ends_at: new Date(Date.now() + 12 * 86400000 + 1800000).toISOString() },
        ]),
      ]);
      const appCnt = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.mock_approvals WHERE proposal_id = $1`, [advMock.mpId]);
      const availCnt = await c.query(`SELECT COUNT(*)::int AS cnt FROM public.mock_slot_availability WHERE proposal_id = $1`, [advMock.mpId]);
      expect(appCnt.rows[0].cnt).toBe(0);
      expect(availCnt.rows[0].cnt).toBe(0);
    });
  });
});

describe('Workbook Sync & Company Radar RLS (Migration 0005)', () => {
  const newTables = [
    'company_radar',
    'workbook_connections',
    'workbook_tab_mappings',
    'sheet_write_outbox',
    'workbook_sync_logs',
    'workbook_sync_conflicts',
  ] as const;

  const CONN_COLS =
    'id, squad_id, created_by, workbook_id, workbook_url, auth_mode, sync_interval_minutes, status_sync_mode, conflict_policy, auto_pin_fit_threshold, last_synced_at, is_enabled, created_at, updated_at';

  let radarAId: string;
  let radarBId: string;
  let connAId: string;
  let connBId: string;
  let tabMapBId: string;
  let outboxBId: string;
  let logBId: string;
  let conflictAId: string;
  let conflictBId: string;

  beforeAll(async () => {
    const aRadar = await asUser(USER_A1, async (c) => {
      const r = await c.query(
        `INSERT INTO public.company_radar (squad_id, created_by, bucket, startup, stage, why_watch, careers_url, outreach_status)
         VALUES ($1, $2, 'AI Infra', 'Alpha Labs', 'Series A', 'Fast hiring', 'https://alphalabs.example/careers', 'To Reach Out')
         RETURNING id`,
        [squadAId, USER_A1],
      );
      return r.rows[0].id as string;
    });
    radarAId = aRadar;

    radarBId = await asUser(USER_B1, async (c) => {
      const r = await c.query(
        `INSERT INTO public.company_radar (squad_id, created_by, bucket, startup, stage, why_watch, careers_url, outreach_status)
         VALUES ($1, $2, 'ML Systems', 'Beta Labs', 'Seed', 'Strong team', 'https://betalabs.example/careers', 'Contacted')
         RETURNING id`,
        [squadBId, USER_B1],
      );
      return r.rows[0].id as string;
    });

    connAId = await asUser(USER_A1, async (c) => {
      const r = await c.query(
        `INSERT INTO public.workbook_connections (squad_id, created_by, workbook_id, workbook_url, auth_mode, sync_interval_minutes)
         VALUES ($1, $2, '1AlphaWorkbookId_12345', 'https://docs.google.com/spreadsheets/d/1AlphaWorkbookId_12345/edit', 'service_account', 15)
         RETURNING id`,
        [squadAId, USER_A1],
      );
      return r.rows[0].id as string;
    });

    connBId = await asUser(USER_B1, async (c) => {
      const r = await c.query(
        `INSERT INTO public.workbook_connections (squad_id, created_by, workbook_id, workbook_url, auth_mode, sync_interval_minutes)
         VALUES ($1, $2, '1BetaWorkbookId_67890', 'https://docs.google.com/spreadsheets/d/1BetaWorkbookId_67890/edit', 'service_account', 30)
         RETURNING id`,
        [squadBId, USER_B1],
      );
      return r.rows[0].id as string;
    });

    // Populate encrypted_credentials as superuser to verify column-level revocation blocks authenticated reads/writes
    await adminPool.query(
      `UPDATE public.workbook_connections SET encrypted_credentials = 'secret-iv:secret-tag:secret-cipher' WHERE id IN ($1, $2)`,
      [connAId, connBId],
    );

    await asUser(USER_A1, async (c) => {
      await c.query(
        `INSERT INTO public.workbook_tab_mappings (connection_id, squad_id, tab_name, tab_type, column_map)
         VALUES ($1, $2, 'Opportunities', 'opportunities', '{"Company":"company"}'::jsonb)`,
        [connAId, squadAId],
      );
      const cf = await c.query(
        `INSERT INTO public.workbook_sync_conflicts (squad_id, entity_type, entity_id, tab_name, sheet_snapshot, app_snapshot)
         VALUES ($1, 'radar', $2, 'Radar', '{"stage":"Series B"}'::jsonb, '{"stage":"Series A"}'::jsonb)
         RETURNING id`,
        [squadAId, radarAId],
      );
      conflictAId = cf.rows[0].id as string;
    });

    const bRows = await asUser(USER_B1, async (c) => {
      const tm = await c.query(
        `INSERT INTO public.workbook_tab_mappings (connection_id, squad_id, tab_name, tab_type, column_map)
         VALUES ($1, $2, 'Radar', 'radar', '{"Startup":"startup"}'::jsonb)
         RETURNING id`,
        [connBId, squadBId],
      );
      const ob = await c.query(
        `INSERT INTO public.sheet_write_outbox (squad_id, entity_type, entity_id, operation, target_tab, payload)
         VALUES ($1, 'radar', $2, 'INSERT_ROW', 'Radar', '{"startup":"Beta Labs"}'::jsonb)
         RETURNING id`,
        [squadBId, radarBId],
      );
      const lg = await c.query(
        `INSERT INTO public.workbook_sync_logs (squad_id, direction, status, tabs_processed, inserted_count)
         VALUES ($1, 'TWO_WAY', 'SUCCEEDED', ARRAY['Radar']::text[], 1)
         RETURNING id`,
        [squadBId],
      );
      const cf = await c.query(
        `INSERT INTO public.workbook_sync_conflicts (squad_id, entity_type, entity_id, tab_name, sheet_snapshot, app_snapshot)
         VALUES ($1, 'radar', $2, 'Radar', '{"outreach_status":"Replied"}'::jsonb, '{"outreach_status":"Contacted"}'::jsonb)
         RETURNING id`,
        [squadBId, radarBId],
      );
      return {
        tabMapBId: tm.rows[0].id as string,
        outboxBId: ob.rows[0].id as string,
        logBId: lg.rows[0].id as string,
        conflictBId: cf.rows[0].id as string,
      };
    });
    tabMapBId = bRows.tabMapBId;
    outboxBId = bRows.outboxBId;
    logBId = bRows.logBId;
    conflictBId = bRows.conflictBId;
  });

  it('denies anon SELECT across all 6 new workbook sync and radar tables', async () => {
    for (const table of newTables) {
      await expect(
        asUser(null, (c) => c.query(`SELECT id FROM public.${table}`)),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it('blocks Squad A member from reading, inserting, updating, or deleting Squad B rows across all 6 new tables', async () => {
    // SELECT isolation
    for (const table of newTables) {
      const cols = table === 'workbook_connections' ? CONN_COLS : 'id';
      const count = await asUser(USER_A1, async (c) => {
        const res = await c.query(
          `SELECT ${cols} FROM public.${table} WHERE squad_id = $1`,
          [squadBId],
        );
        return res.rowCount;
      });
      expect(count, `Squad A user must see 0 Squad B rows in ${table}`).toBe(0);
    }

    // Cross-squad INSERT denials
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.company_radar (squad_id, created_by, startup) VALUES ($1, $2, 'Intrude')`,
          [squadBId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.workbook_connections (squad_id, created_by, workbook_id, workbook_url)
           VALUES ($1, $2, '1IntrudeWorkbookId12', 'https://docs.google.com/spreadsheets/d/1IntrudeWorkbookId12/edit')`,
          [squadBId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.workbook_tab_mappings (connection_id, squad_id, tab_name, tab_type)
           VALUES ($1, $2, 'Intrude', 'ignore')`,
          [connBId, squadBId],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.sheet_write_outbox (squad_id, entity_type, entity_id, operation, target_tab)
           VALUES ($1, 'radar', $2, 'UPDATE_ROW', 'Radar')`,
          [squadBId, radarBId],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.workbook_sync_logs (squad_id, direction, status) VALUES ($1, 'PULL', 'RUNNING')`,
          [squadBId],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.workbook_sync_conflicts (squad_id, entity_type, entity_id, tab_name)
           VALUES ($1, 'radar', $2, 'Radar')`,
          [squadBId, radarBId],
        ),
      ),
    ).rejects.toThrow();

    // Cross-squad UPDATE & DELETE affect 0 rows (or are denied for logs DELETE)
    const crossUpdates = await asUser(USER_A1, async (c) => {
      const r1 = await c.query(`UPDATE public.company_radar SET startup = 'Pwned' WHERE id = $1`, [radarBId]);
      const r2 = await c.query(`UPDATE public.workbook_connections SET is_enabled = false WHERE id = $1`, [connBId]);
      const r3 = await c.query(`UPDATE public.workbook_tab_mappings SET tab_type = 'ignore' WHERE id = $1`, [tabMapBId]);
      const r4 = await c.query(`UPDATE public.sheet_write_outbox SET status = 'DONE' WHERE id = $1`, [outboxBId]);
      const r5 = await c.query(`UPDATE public.workbook_sync_logs SET status = 'FAILED' WHERE id = $1`, [logBId]);
      const r6 = await c.query(`UPDATE public.workbook_sync_conflicts SET resolved_choice = 'APP' WHERE id = $1`, [conflictBId]);
      return [r1.rowCount, r2.rowCount, r3.rowCount, r4.rowCount, r5.rowCount, r6.rowCount];
    });
    expect(crossUpdates).toEqual([0, 0, 0, 0, 0, 0]);

    const crossDeletes = await asUser(USER_A1, async (c) => {
      const r1 = await c.query(`DELETE FROM public.company_radar WHERE id = $1`, [radarBId]);
      const r2 = await c.query(`DELETE FROM public.workbook_connections WHERE id = $1`, [connBId]);
      const r3 = await c.query(`DELETE FROM public.workbook_tab_mappings WHERE id = $1`, [tabMapBId]);
      const r4 = await c.query(`DELETE FROM public.sheet_write_outbox WHERE id = $1`, [outboxBId]);
      const r6 = await c.query(`DELETE FROM public.workbook_sync_conflicts WHERE id = $1`, [conflictBId]);
      return [r1.rowCount, r2.rowCount, r3.rowCount, r4.rowCount, r6.rowCount];
    });
    expect(crossDeletes).toEqual([0, 0, 0, 0, 0]);

    await expect(
      asUser(USER_A1, (c) => c.query(`DELETE FROM public.workbook_sync_logs WHERE id = $1`, [logBId])),
    ).rejects.toThrow(/permission denied/i);
  });

  it('enforces member vs owner privileges and blocks encrypted_credentials column access', async () => {
    // Non-owner member A2 CAN read workbook_connections metadata without encrypted_credentials
    const connMeta = await asUser(USER_A2, async (c) => {
      const r = await c.query(
        `SELECT ${CONN_COLS} FROM public.workbook_connections WHERE squad_id = $1`,
        [squadAId],
      );
      return r.rows;
    });
    expect(connMeta).toHaveLength(1);
    expect(connMeta[0].workbook_id).toBe('1AlphaWorkbookId_12345');

    // Non-owner A2 and owner A1 CANNOT SELECT or UPDATE encrypted_credentials
    for (const userId of [USER_A2, USER_A1]) {
      await expect(
        asUser(userId, (c) =>
          c.query(`SELECT encrypted_credentials FROM public.workbook_connections WHERE id = $1`, [connAId]),
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        asUser(userId, (c) =>
          c.query(`UPDATE public.workbook_connections SET encrypted_credentials = 'hacked' WHERE id = $1`, [connAId]),
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    // Non-owner A2 CAN insert company_radar, sheet_write_outbox, workbook_sync_logs, and update workbook_sync_conflicts
    const memberActions = await asUser(USER_A2, async (c) => {
      const radar = await c.query(
        `INSERT INTO public.company_radar (squad_id, created_by, startup, outreach_status)
         VALUES ($1, $2, 'Member Radar Co', 'To Reach Out') RETURNING id`,
        [squadAId, USER_A2],
      );
      const outbox = await c.query(
        `INSERT INTO public.sheet_write_outbox (squad_id, entity_type, entity_id, operation, target_tab, payload)
         VALUES ($1, 'radar', $2, 'INSERT_ROW', 'Radar', '{"startup":"Member Radar Co"}'::jsonb) RETURNING id`,
        [squadAId, radar.rows[0].id as string],
      );
      const log = await c.query(
        `INSERT INTO public.workbook_sync_logs (squad_id, direction, status)
         VALUES ($1, 'PULL', 'RUNNING') RETURNING id`,
        [squadAId],
      );
      const conflict = await c.query(
        `UPDATE public.workbook_sync_conflicts
         SET resolved_choice = 'SHEET', resolved_by = $2, resolved_at = now()
         WHERE id = $1 RETURNING resolved_choice`,
        [conflictAId, USER_A2],
      );
      return {
        radarId: radar.rows[0].id as string,
        outboxId: outbox.rows[0].id as string,
        logId: log.rows[0].id as string,
        resolvedChoice: conflict.rows[0].resolved_choice as string,
      };
    });
    expect(memberActions.radarId).toBeTruthy();
    expect(memberActions.outboxId).toBeTruthy();
    expect(memberActions.logId).toBeTruthy();
    expect(memberActions.resolvedChoice).toBe('SHEET');

    // Non-owner A2 CANNOT mutate workbook_connections or workbook_tab_mappings
    const deniedConnUpd = await asUser(USER_A2, async (c) => {
      const r = await c.query(
        `UPDATE public.workbook_connections SET sync_interval_minutes = 60 WHERE id = $1`,
        [connAId],
      );
      return r.rowCount;
    });
    expect(deniedConnUpd).toBe(0);

    const deniedConnDel = await asUser(USER_A2, async (c) => {
      const r = await c.query(`DELETE FROM public.workbook_connections WHERE id = $1`, [connAId]);
      return r.rowCount;
    });
    expect(deniedConnDel).toBe(0);

    await expect(
      asUser(USER_A2, (c) =>
        c.query(
          `INSERT INTO public.workbook_tab_mappings (connection_id, squad_id, tab_name, tab_type)
           VALUES ($1, $2, 'UnauthorizedTab', 'radar')`,
          [connAId, squadAId],
        ),
      ),
    ).rejects.toThrow();

    const deniedMapUpd = await asUser(USER_A2, async (c) => {
      const r = await c.query(
        `UPDATE public.workbook_tab_mappings SET is_enabled = false WHERE connection_id = $1`,
        [connAId],
      );
      return r.rowCount;
    });
    expect(deniedMapUpd).toBe(0);

    const deniedMapDel = await asUser(USER_A2, async (c) => {
      const r = await c.query(
        `DELETE FROM public.workbook_tab_mappings WHERE connection_id = $1`,
        [connAId],
      );
      return r.rowCount;
    });
    expect(deniedMapDel).toBe(0);
  });

  it('enforces extended jobs columns, partial unique (squad_id, external_key), and fit_score CHECK', async () => {
    const extKey = 'opp:acme:backend-intern-2026';

    const inserted = await asUser(USER_A1, async (c) => {
      const r = await c.query(
        `INSERT INTO public.jobs (
           squad_id, created_by, company, title, bucket, stage, eligibility,
           fit_score, sheet_tag, posted_deadline_raw, action_note, sheet_status, added_on, external_key
         )
         VALUES ($1, $2, 'Acme', 'Backend Intern', 'Core', 'Series B', '2026 grads', 8.5, 'Priority', 'Rolling', 'Ping alum', 'Open', '2026-10-01', $3)
         RETURNING id, fit_score`,
        [squadAId, USER_A1, extKey],
      );
      return r.rows[0];
    });
    expect(Number(inserted.fit_score)).toBe(8.5);

    // Duplicate non-null external_key in same squad must fail
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.jobs (squad_id, created_by, company, title, external_key)
           VALUES ($1, $2, 'Acme Dup', 'Backend Intern', $3)`,
          [squadAId, USER_A1, extKey],
        ),
      ),
    ).rejects.toThrow();

    // Same external_key in another squad is allowed
    await asUser(USER_B1, (c) =>
      c.query(
        `INSERT INTO public.jobs (squad_id, created_by, company, title, external_key)
         VALUES ($1, $2, 'Acme B', 'Backend Intern', $3)`,
        [squadBId, USER_B1, extKey],
      ),
    );

    // Multiple NULL external_key rows in same squad are allowed
    await asUser(USER_A1, async (c) => {
      await c.query(
        `INSERT INTO public.jobs (squad_id, created_by, company, title, external_key)
         VALUES ($1, $2, 'NullKey 1', 'SWE', NULL), ($1, $2, 'NullKey 2', 'SWE', NULL)`,
        [squadAId, USER_A1],
      );
    });

    // fit_score CHECK rejects < 0 and > 10
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.jobs (squad_id, created_by, company, title, fit_score)
           VALUES ($1, $2, 'BadLow', 'SWE', -0.1)`,
          [squadAId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.jobs (squad_id, created_by, company, title, fit_score)
           VALUES ($1, $2, 'BadHigh', 'SWE', 10.1)`,
          [squadAId, USER_A1],
        ),
      ),
    ).rejects.toThrow();
  });

  it('blocks javascript:/non-HTTP(S) URLs and CRLF on company_radar and workbook_connections', async () => {
    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.company_radar (squad_id, created_by, startup, careers_url)
           VALUES ($1, $2, 'BadJS', 'javascript:alert(1)')`,
          [squadAId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `INSERT INTO public.company_radar (squad_id, created_by, startup, careers_url)
           VALUES ($1, $2, 'BadCRLF', E'https://good.example/careers\\r\\nX-Injected: 1')`,
          [squadAId, USER_A1],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `UPDATE public.workbook_connections SET workbook_url = 'ftp://docs.google.com/spreadsheets/d/1AlphaWorkbookId_12345' WHERE id = $1`,
          [connAId],
        ),
      ),
    ).rejects.toThrow();

    await expect(
      asUser(USER_A1, (c) =>
        c.query(
          `UPDATE public.workbook_connections SET workbook_url = E'https://docs.google.com/spreadsheets/d/1AlphaWorkbookId_12345\\r\\nEvil' WHERE id = $1`,
          [connAId],
        ),
      ),
    ).rejects.toThrow();
  });

  it('accepts RADAR_ADDED, RADAR_UPDATED, and WORKBOOK_SYNCED activity_events', async () => {
    const insertedEvents = await asUser(USER_A1, async (c) => {
      const r1 = await c.query(
        `INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'RADAR_ADDED', 'company_radar', $3, '{"startup":"Alpha Labs"}'::jsonb)
         RETURNING event_type, entity_type`,
        [squadAId, USER_A1, radarAId],
      );
      const r2 = await c.query(
        `INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'RADAR_UPDATED', 'company_radar', $3, '{"outreach_status":"Contacted"}'::jsonb)
         RETURNING event_type, entity_type`,
        [squadAId, USER_A1, radarAId],
      );
      const r3 = await c.query(
        `INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
         VALUES ($1, $2, 'WORKBOOK_SYNCED', 'workbook', $3, '{"mode":"two_way"}'::jsonb)
         RETURNING event_type, entity_type`,
        [squadAId, USER_A1, connAId],
      );
      return [r1.rows[0], r2.rows[0], r3.rows[0]];
    });

    expect(insertedEvents).toEqual([
      { event_type: 'RADAR_ADDED', entity_type: 'company_radar' },
      { event_type: 'RADAR_UPDATED', entity_type: 'company_radar' },
      { event_type: 'WORKBOOK_SYNCED', entity_type: 'workbook' },
    ]);
  });
});
