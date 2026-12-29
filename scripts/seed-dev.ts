import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath });
}
dotenv.config();

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';

const SEED_USERS = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    email: 'alex@seed.seekrs.app',
    display_name: 'Alex Chen',
    avatar_url: 'https://api.dicebear.com/9.x/initials/svg?seed=Alex%20Chen',
    bio: 'Systems & backend engineer focused on distributed storage, Go/Rust, and high-throughput APIs.',
    target_roles: ['Backend SWE', 'Distributed Systems', 'Infrastructure Intern'],
    graduation_window: 'May 2026',
    timezone: 'America/Los_Angeles',
    github_url: 'https://github.com/alexchen-dev',
    linkedin_url: 'https://linkedin.com/in/alexchen-dev',
    leetcode_url: 'https://leetcode.com/u/alexchen',
    portfolio_url: 'https://alexchen.dev',
    other_url: null,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    email: 'maya@seed.seekrs.app',
    display_name: 'Maya Patel',
    avatar_url: 'https://api.dicebear.com/9.x/initials/svg?seed=Maya%20Patel',
    bio: 'Full-stack product engineer building TypeScript/React apps and ML developer tooling.',
    target_roles: ['Full-Stack SWE', 'Product Engineer', 'Frontend Intern'],
    graduation_window: 'May 2026',
    timezone: 'America/New_York',
    github_url: 'https://github.com/mayapatel-eng',
    linkedin_url: 'https://linkedin.com/in/mayapatel-eng',
    leetcode_url: 'https://leetcode.com/u/mayapatel',
    portfolio_url: 'https://mayapatel.io',
    other_url: null,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    email: 'jordan@seed.seekrs.app',
    display_name: 'Jordan Kim',
    avatar_url: 'https://api.dicebear.com/9.x/initials/svg?seed=Jordan%20Kim',
    bio: 'CS grad student researching LLM inference optimization, CUDA kernels, and vector indexing.',
    target_roles: ['ML Engineer', 'Applied AI Intern', 'Systems SWE'],
    graduation_window: 'Dec 2026',
    timezone: 'America/Chicago',
    github_url: 'https://github.com/jordankim-ml',
    linkedin_url: 'https://linkedin.com/in/jordankim-ml',
    leetcode_url: 'https://leetcode.com/u/jordankim',
    portfolio_url: 'https://jordankim.ai',
    other_url: 'https://x.com/jordankim_ml',
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    email: 'priya@seed.seekrs.app',
    display_name: 'Priya Nair',
    avatar_url: 'https://api.dicebear.com/9.x/initials/svg?seed=Priya%20Nair',
    bio: 'Platform & SRE enthusiast automating Kubernetes pipelines, observability, and cloud security.',
    target_roles: ['Platform Engineer', 'Cloud Security', 'Backend SWE'],
    graduation_window: 'Jun 2026',
    timezone: 'Europe/London',
    github_url: 'https://github.com/priyanair-ops',
    linkedin_url: 'https://linkedin.com/in/priyanair-ops',
    leetcode_url: 'https://leetcode.com/u/priyanair',
    portfolio_url: null,
    other_url: null,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    email: 'sam@seed.seekrs.app',
    display_name: 'Sam Rivera',
    avatar_url: 'https://api.dicebear.com/9.x/initials/svg?seed=Sam%20Rivera',
    bio: 'Fintech & low-latency C++/Python builder preparing for quant dev and backend roles.',
    target_roles: ['Quant Dev', 'Core Backend', 'SWE New Grad'],
    graduation_window: 'May 2026',
    timezone: 'UTC',
    github_url: 'https://github.com/samrivera-io',
    linkedin_url: 'https://linkedin.com/in/samrivera-io',
    leetcode_url: 'https://leetcode.com/u/samrivera',
    portfolio_url: 'https://samrivera.dev',
    other_url: null,
  },
] as const;

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600 * 1000).toISOString();
const daysFromNow = (d: number) => hoursFromNow(d * 24);

async function ensureAuthUser(
  supabase: SupabaseClient,
  user: (typeof SEED_USERS)[number],
): Promise<string> {
  const { data: existingById } = await supabase.auth.admin.getUserById(user.id);
  if (existingById?.user) {
    return existingById.user.id;
  }

  const { data: created, error } = await supabase.auth.admin.createUser({
    id: user.id,
    email: user.email,
    email_confirm: true,
    user_metadata: {
      full_name: user.display_name,
      avatar_url: user.avatar_url,
    },
  });

  if (!error && created.user) {
    return created.user.id;
  }

  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) throw listErr;
  const matched = listData.users.find((u) => u.email?.toLowerCase() === user.email.toLowerCase());
  if (!matched) {
    throw error ?? new Error(`Failed to resolve seed auth user ${user.email}`);
  }
  return matched.id;
}

async function main() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment or .env.local',
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Auth Users + Profiles
  const resolvedIds: Record<string, string> = {};
  for (const u of SEED_USERS) {
    resolvedIds[u.id] = await ensureAuthUser(supabase, u);
  }
  const uid = (canonical: string) => resolvedIds[canonical] ?? canonical;

  const { error: profilesErr } = await supabase.from('profiles').upsert(
    SEED_USERS.map((u) => ({
      id: uid(u.id),
      display_name: u.display_name,
      avatar_url: u.avatar_url,
      bio: u.bio,
      target_roles: [...u.target_roles],
      graduation_window: u.graduation_window,
      timezone: u.timezone,
      github_url: u.github_url,
      linkedin_url: u.linkedin_url,
      leetcode_url: u.leetcode_url,
      portfolio_url: u.portfolio_url,
      other_url: u.other_url,
    })),
    { onConflict: 'id' },
  );
  if (profilesErr) throw profilesErr;

  // 2. Squad
  const ownerId = uid('11111111-1111-4111-8111-111111111101');
  const { error: squadErr } = await supabase.from('squads').upsert(
    {
      id: SQUAD_ID,
      name: 'Seekrs Alpha — Summer 2026',
      target_season: 'Summer 2026 Internships & New Grad',
      role_focus: 'SWE / Systems / ML / Product',
      invite_code: 'SEEKRS26',
      created_by: ownerId,
    },
    { onConflict: 'id' },
  );
  if (squadErr) throw squadErr;

  // 3. Upload Sample Resume PDF & Upsert Squad Members
  const resumeFixturePath = path.resolve(process.cwd(), 'scripts/fixtures/seed-resume.pdf');
  const pdfBuffer = fs.readFileSync(resumeFixturePath);
  const objectKey = `${SQUAD_ID}/${ownerId}/alex-chen-resume.pdf`;

  const { error: bucketErr } = await supabase.storage.createBucket('resumes', {
    public: false,
    fileSizeLimit: 10485760,
    allowedMimeTypes: ['application/pdf'],
  });
  if (bucketErr && !bucketErr.message.toLowerCase().includes('already exists')) {
    throw bucketErr;
  }

  const { error: uploadErr } = await supabase.storage.from('resumes').upload(objectKey, pdfBuffer, {
    contentType: 'application/pdf',
    upsert: true,
  });
  if (uploadErr) throw uploadErr;

  const { error: membersErr } = await supabase.from('squad_members').upsert(
    SEED_USERS.map((u, idx) => ({
      squad_id: SQUAD_ID,
      user_id: uid(u.id),
      role: idx === 0 ? 'owner' : 'member',
      resume_path: idx === 0 ? objectKey : null,
      resume_file_name: idx === 0 ? 'alex-chen-resume.pdf' : null,
      resume_size_bytes: idx === 0 ? pdfBuffer.byteLength : null,
      resume_updated_at: idx === 0 ? hoursFromNow(-48) : null,
    })),
    { onConflict: 'squad_id,user_id' },
  );
  if (membersErr) throw membersErr;

  // 4. External Stats Cache
  const statsRows = [
    {
      id: '66666666-6666-4666-8666-666666666601',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111101'),
      provider: 'github',
      username: 'alexchen-dev',
      stats: { publicRepos: 34, followers: 182, topLanguages: ['Go', 'Rust', 'TypeScript'], recentStars: 415 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666602',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111101'),
      provider: 'leetcode',
      username: 'alexchen',
      stats: { totalSolved: 318, easy: 102, medium: 168, hard: 48, ranking: 24180 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666603',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111102'),
      provider: 'github',
      username: 'mayapatel-eng',
      stats: { publicRepos: 28, followers: 240, topLanguages: ['TypeScript', 'Python', 'CSS'], recentStars: 520 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666604',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111102'),
      provider: 'leetcode',
      username: 'mayapatel',
      stats: { totalSolved: 245, easy: 95, medium: 124, hard: 26, ranking: 41900 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666605',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111103'),
      provider: 'github',
      username: 'jordankim-ml',
      stats: { publicRepos: 19, followers: 130, topLanguages: ['Python', 'C++', 'CUDA'], recentStars: 290 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666606',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111104'),
      provider: 'github',
      username: 'priyanair-ops',
      stats: { publicRepos: 22, followers: 96, topLanguages: ['Go', 'HCL', 'Shell'], recentStars: 140 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
    {
      id: '66666666-6666-4666-8666-666666666607',
      squad_id: SQUAD_ID,
      user_id: uid('11111111-1111-4111-8111-111111111105'),
      provider: 'leetcode',
      username: 'samrivera',
      stats: { totalSolved: 412, easy: 110, medium: 214, hard: 88, ranking: 11250 },
      fetch_status: 'ok',
      fetched_at: new Date().toISOString(),
      expires_at: hoursFromNow(6),
    },
  ];
  const { error: statsErr } = await supabase
    .from('external_stats_cache')
    .upsert(statsRows, { onConflict: 'squad_id,user_id,provider' });
  if (statsErr) throw statsErr;

  // 5. Resume Comments
  const { error: rcErr } = await supabase.from('resume_comments').upsert(
    [
      {
        id: '77777777-7777-4777-8777-777777777701',
        squad_id: SQUAD_ID,
        target_user_id: ownerId,
        author_id: uid('11111111-1111-4111-8111-111111111102'),
        anchor_section: 'Experience',
        page_number: 1,
        body: 'Quantify the p99 latency drop on the Raft log compaction bullet (e.g., 42ms -> 11ms).',
        status: 'OPEN',
        resolved_by: null,
        resolved_at: null,
      },
      {
        id: '77777777-7777-4777-8777-777777777702',
        squad_id: SQUAD_ID,
        target_user_id: ownerId,
        author_id: uid('11111111-1111-4111-8111-111111111103'),
        anchor_section: 'Projects',
        page_number: 1,
        body: 'Add a direct GitHub link and benchmark throughput numbers for your distributed KV store.',
        status: 'OPEN',
        resolved_by: null,
        resolved_at: null,
      },
      {
        id: '77777777-7777-4777-8777-777777777703',
        squad_id: SQUAD_ID,
        target_user_id: ownerId,
        author_id: uid('11111111-1111-4111-8111-111111111104'),
        anchor_section: 'Skills',
        page_number: 1,
        body: 'Move PostgreSQL & Kubernetes earlier in the backend stack line so ATS parsers catch them first.',
        status: 'RESOLVED',
        resolved_by: ownerId,
        resolved_at: hoursFromNow(-14),
      },
      {
        id: '77777777-7777-4777-8777-777777777704',
        squad_id: SQUAD_ID,
        target_user_id: ownerId,
        author_id: uid('11111111-1111-4111-8111-111111111105'),
        anchor_section: 'Formatting',
        page_number: 1,
        body: 'Tighten top header margin by 4px so the bottom Education line stays comfortably on 1 page.',
        status: 'RESOLVED',
        resolved_by: ownerId,
        resolved_at: hoursFromNow(-10),
      },
    ],
    { onConflict: 'id' },
  );
  if (rcErr) throw rcErr;

  // 6. 11 Jobs + Pins + Upvotes + Statuses
  const jobsData = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      squad_id: SQUAD_ID,
      created_by: ownerId,
      url: 'https://stripe.com/jobs/listing/swe-intern-backend/101',
      normalized_url: 'https://stripe.com/jobs/listing/swe-intern-backend/101',
      company: 'Stripe',
      title: 'Software Engineer Intern — Core Payments',
      location: 'San Francisco, CA',
      work_mode: 'Hybrid',
      compensation: '$62/hr + $2.5k housing',
      deadline_at: hoursFromNow(18),
      notes: 'Priority referral available through Alex. Focus on idempotency keys & SQL consistency.',
      tags: ['Backend', 'Distributed Systems', 'Referral'],
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111102'),
      url: 'https://vercel.com/careers/product-engineer-intern',
      normalized_url: 'https://vercel.com/careers/product-engineer-intern',
      company: 'Vercel',
      title: 'Product Engineer Intern (Next.js Runtime)',
      location: 'Remote (US/EU)',
      work_mode: 'Remote',
      compensation: '$58/hr',
      deadline_at: hoursFromNow(36),
      notes: 'Portfolio + open-source PR links strongly encouraged in the application form.',
      tags: ['Frontend', 'Next.js', 'TypeScript'],
    },
    {
      id: '33333333-3333-4333-8333-333333333303',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111103'),
      url: 'https://www.anthropic.com/careers/swe-intern-inference',
      normalized_url: 'https://anthropic.com/careers/swe-intern-inference',
      company: 'Anthropic',
      title: 'Systems SWE Intern — Inference Kernels',
      location: 'San Francisco, CA',
      work_mode: 'Onsite',
      compensation: '$68/hr + relocation',
      deadline_at: daysFromNow(4),
      notes: 'Strong focus on Python/C++ profiling, batching, and distributed GPU scheduling.',
      tags: ['ML Systems', 'C++', 'Python'],
    },
    {
      id: '33333333-3333-4333-8333-333333333304',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111104'),
      url: 'https://supabase.com/careers/postgres-cloud-intern',
      normalized_url: 'https://supabase.com/careers/postgres-cloud-intern',
      company: 'Supabase',
      title: 'Database Platform Engineer Intern',
      location: 'Remote (Global)',
      work_mode: 'Remote',
      compensation: '$55/hr',
      deadline_at: daysFromNow(6),
      notes: 'Great overlap with our Postgres RLS & connection pooling study notes.',
      tags: ['PostgreSQL', 'Go', 'Cloud'],
    },
    {
      id: '33333333-3333-4333-8333-333333333305',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111105'),
      url: 'https://www.datadoghq.com/careers/swe-new-grad-timeseries',
      normalized_url: 'https://datadoghq.com/careers/swe-new-grad-timeseries',
      company: 'Datadog',
      title: 'Software Engineer — Time-Series Storage',
      location: 'New York, NY',
      work_mode: 'Hybrid',
      compensation: '$165k base + equity',
      deadline_at: daysFromNow(9),
      notes: 'Take-home / OA tests concurrent Go channels and memory-mapped ring buffers.',
      tags: ['Go', 'Storage', 'New Grad'],
    },
    {
      id: '33333333-3333-4333-8333-333333333306',
      squad_id: SQUAD_ID,
      created_by: ownerId,
      url: 'https://linear.app/careers/fullstack-product-eng',
      normalized_url: 'https://linear.app/careers/fullstack-product-eng',
      company: 'Linear',
      title: 'Full-Stack Sync Engine Engineer',
      location: 'Remote',
      work_mode: 'Remote',
      compensation: '$170k + equity',
      deadline_at: daysFromNow(11),
      notes: 'Zero-latency sync architecture, IndexedDB, and keyboard-first UX craft.',
      tags: ['TypeScript', 'Sync', 'Product'],
    },
    {
      id: '33333333-3333-4333-8333-333333333307',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111102'),
      url: 'https://www.figma.com/careers/swe-intern-multiplayer',
      normalized_url: 'https://figma.com/careers/swe-intern-multiplayer',
      company: 'Figma',
      title: 'Software Engineer Intern — Multiplayer',
      location: 'San Francisco, CA',
      work_mode: 'Hybrid',
      compensation: '$60/hr + housing',
      deadline_at: daysFromNow(13),
      notes: 'CRDTs, WebSockets, and collaborative state reconciliation.',
      tags: ['CRDT', 'WebSockets', 'TypeScript'],
    },
    {
      id: '33333333-3333-4333-8333-333333333308',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111104'),
      url: 'https://www.cloudflare.com/careers/systems-intern-edge',
      normalized_url: 'https://cloudflare.com/careers/systems-intern-edge',
      company: 'Cloudflare',
      title: 'Systems Engineer Intern — Edge Proxy',
      location: 'London, UK',
      work_mode: 'Hybrid',
      compensation: '£48k pro-rata',
      deadline_at: daysFromNow(21),
      notes: 'Rust / Pingora HTTP proxy internals and anycast routing.',
      tags: ['Rust', 'Networking', 'London'],
    },
    {
      id: '33333333-3333-4333-8333-333333333309',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111105'),
      url: 'https://ramp.com/careers/backend-swe-new-grad',
      normalized_url: 'https://ramp.com/careers/backend-swe-new-grad',
      company: 'Ramp',
      title: 'Backend Software Engineer — Ledger',
      location: 'New York, NY',
      work_mode: 'Onsite',
      compensation: '$180k + bonus',
      deadline_at: null,
      notes: 'Rolling review — apply early. Python + Elixir + double-entry accounting.',
      tags: ['Fintech', 'Python', 'New Grad'],
    },
    {
      id: '33333333-3333-4333-8333-333333333310',
      squad_id: SQUAD_ID,
      created_by: uid('11111111-1111-4111-8111-111111111103'),
      url: 'https://scale.com/careers/ml-infra-intern',
      normalized_url: 'https://scale.com/careers/ml-infra-intern',
      company: 'Scale AI',
      title: 'ML Infrastructure Intern',
      location: 'San Francisco, CA',
      work_mode: 'Onsite',
      compensation: '$59/hr',
      deadline_at: daysFromNow(-2),
      notes: 'Early-bird batch closed; keep open for spring re-opening notes.',
      tags: ['ML Infra', 'Kubernetes'],
    },
    {
      id: '33333333-3333-4333-8333-333333333311',
      squad_id: SQUAD_ID,
      created_by: ownerId,
      url: 'https://tailscale.com/careers/control-plane-swe',
      normalized_url: 'https://tailscale.com/careers/control-plane-swe',
      company: 'Tailscale',
      title: 'Control Plane Engineer Intern',
      location: 'Remote',
      work_mode: 'Remote',
      compensation: '$56/hr',
      deadline_at: daysFromNow(5),
      notes: 'Go + SQLite/Postgres control plane coordination & WireGuard ACLs.',
      tags: ['Go', 'Security', 'Remote'],
    },
  ];
  const { error: jobsErr } = await supabase.from('jobs').upsert(jobsData, { onConflict: 'id' });
  if (jobsErr) throw jobsErr;

  const { error: pinsErr } = await supabase.from('job_pins').upsert(
    [
      {
        id: '34343434-3434-4434-8434-343434343401',
        squad_id: SQUAD_ID,
        job_id: '33333333-3333-4333-8333-333333333301',
        pinned_by: ownerId,
        pin_order: 1,
      },
      {
        id: '34343434-3434-4434-8434-343434343402',
        squad_id: SQUAD_ID,
        job_id: '33333333-3333-4333-8333-333333333302',
        pinned_by: uid('11111111-1111-4111-8111-111111111102'),
        pin_order: 2,
      },
      {
        id: '34343434-3434-4434-8434-343434343403',
        squad_id: SQUAD_ID,
        job_id: '33333333-3333-4333-8333-333333333303',
        pinned_by: uid('11111111-1111-4111-8111-111111111103'),
        pin_order: 3,
      },
    ],
    { onConflict: 'job_id' },
  );
  if (pinsErr) throw pinsErr;

  const { error: upvotesErr } = await supabase.from('job_upvotes').upsert(
    [
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: ownerId },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: uid('11111111-1111-4111-8111-111111111102') },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: uid('11111111-1111-4111-8111-111111111103') },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: uid('11111111-1111-4111-8111-111111111105') },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333302', user_id: ownerId },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333302', user_id: uid('11111111-1111-4111-8111-111111111102') },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333303', user_id: uid('11111111-1111-4111-8111-111111111103') },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333303', user_id: uid('11111111-1111-4111-8111-111111111104') },
    ],
    { onConflict: 'job_id,user_id' },
  );
  if (upvotesErr) throw upvotesErr;

  const { error: statusesErr } = await supabase.from('job_member_statuses').upsert(
    [
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: ownerId, status: 'Interview' },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'OA' },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333301', user_id: uid('11111111-1111-4111-8111-111111111105'), status: 'Offer' },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333302', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'Interview' },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333306', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'Offer' },
      { squad_id: SQUAD_ID, job_id: '33333333-3333-4333-8333-333333333310', user_id: uid('11111111-1111-4111-8111-111111111103'), status: 'Rejected' },
    ],
    { onConflict: 'job_id,user_id' },
  );
  if (statusesErr) throw statusesErr;

  // 7. 3 Mock Proposals (insert PROPOSED first, insert slots, then lock #2 & complete #3)
  const { error: mockInsertErr } = await supabase.from('mock_proposals').upsert(
    [
      {
        id: '44444444-4444-4444-8444-444444444401',
        squad_id: SQUAD_ID,
        created_by: ownerId,
        title: 'Stripe Payment Ledger System Design',
        focus_topic: 'System Design',
        linked_job_id: '33333333-3333-4333-8333-333333333301',
        interviewer_id: uid('11111111-1111-4111-8111-111111111102'),
        interviewee_id: ownerId,
        observer_ids: [uid('11111111-1111-4111-8111-111111111104')],
        duration_minutes: 60,
        meeting_link: 'https://meet.google.com/seekrs-sys-design',
        status: 'PROPOSED',
        locked_slot_id: null,
        locked_at: null,
      },
      {
        id: '44444444-4444-4444-8444-444444444402',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111103'),
        title: 'Graphs & Topological Sort Speed Drill',
        focus_topic: 'DSA',
        linked_job_id: '33333333-3333-4333-8333-333333333303',
        interviewer_id: uid('11111111-1111-4111-8111-111111111105'),
        interviewee_id: uid('11111111-1111-4111-8111-111111111103'),
        observer_ids: [],
        duration_minutes: 45,
        meeting_link: 'https://meet.google.com/seekrs-dsa-graphs',
        status: 'PROPOSED',
        locked_slot_id: null,
        locked_at: null,
      },
      {
        id: '44444444-4444-4444-8444-444444444403',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111102'),
        title: 'Vercel Product & Resume Deep Dive',
        focus_topic: 'Resume Grill',
        linked_job_id: '33333333-3333-4333-8333-333333333302',
        interviewer_id: ownerId,
        interviewee_id: uid('11111111-1111-4111-8111-111111111102'),
        observer_ids: [uid('11111111-1111-4111-8111-111111111103')],
        duration_minutes: 30,
        meeting_link: 'https://meet.google.com/seekrs-resume-grill',
        status: 'PROPOSED',
        locked_slot_id: null,
        locked_at: null,
      },
    ],
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (mockInsertErr) throw mockInsertErr;

  const { error: slotsErr } = await supabase.from('mock_slots').upsert(
    [
      { id: '45454545-4545-4545-8545-454545454501', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_order: 1, starts_at: daysFromNow(2), ends_at: hoursFromNow(49) },
      { id: '45454545-4545-4545-8545-454545454502', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_order: 2, starts_at: daysFromNow(3), ends_at: hoursFromNow(73) },
      { id: '45454545-4545-4545-8545-454545454503', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_order: 3, starts_at: daysFromNow(4), ends_at: hoursFromNow(97) },
      { id: '45454545-4545-4545-8545-454545454504', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', slot_order: 1, starts_at: daysFromNow(1), ends_at: hoursFromNow(24.75) },
      { id: '45454545-4545-4545-8545-454545454505', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', slot_order: 2, starts_at: daysFromNow(2), ends_at: hoursFromNow(48.75) },
      { id: '45454545-4545-4545-8545-454545454506', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', slot_order: 1, starts_at: daysFromNow(-3), ends_at: hoursFromNow(-71.5) },
      { id: '45454545-4545-4545-8545-454545454507', squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', slot_order: 2, starts_at: daysFromNow(-2), ends_at: hoursFromNow(-47.5) },
    ],
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (slotsErr) throw slotsErr;

  const { error: lockMockErr } = await supabase
    .from('mock_proposals')
    .update({ status: 'LOCKED', locked_slot_id: '45454545-4545-4545-8545-454545454504', locked_at: hoursFromNow(-6), version: 2 })
    .eq('id', '44444444-4444-4444-8444-444444444402')
    .is('locked_slot_id', null);
  if (lockMockErr) throw lockMockErr;

  const { error: completeMockErr } = await supabase
    .from('mock_proposals')
    .update({ status: 'COMPLETED', locked_slot_id: '45454545-4545-4545-8545-454545454506', locked_at: daysFromNow(-4), version: 2 })
    .eq('id', '44444444-4444-4444-8444-444444444403')
    .is('locked_slot_id', null);
  if (completeMockErr) throw completeMockErr;

  const { error: availErr } = await supabase.from('mock_slot_availability').upsert(
    [
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_id: '45454545-4545-4545-8545-454545454501', user_id: ownerId, status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_id: '45454545-4545-4545-8545-454545454501', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_id: '45454545-4545-4545-8545-454545454502', user_id: ownerId, status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', slot_id: '45454545-4545-4545-8545-454545454502', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'UNAVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', slot_id: '45454545-4545-4545-8545-454545454504', user_id: uid('11111111-1111-4111-8111-111111111105'), status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', slot_id: '45454545-4545-4545-8545-454545454504', user_id: uid('11111111-1111-4111-8111-111111111103'), status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', slot_id: '45454545-4545-4545-8545-454545454506', user_id: ownerId, status: 'AVAILABLE' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', slot_id: '45454545-4545-4545-8545-454545454506', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'AVAILABLE' },
    ],
    { onConflict: 'slot_id,user_id' },
  );
  if (availErr) throw availErr;

  const { error: approvalsErr } = await supabase.from('mock_approvals').upsert(
    [
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444401', user_id: ownerId, decision: 'APPROVE', comment: 'Slot 1 works cleanly for PST.' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', user_id: uid('11111111-1111-4111-8111-111111111105'), decision: 'APPROVE', comment: 'Ready with two hard graph problems.' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444402', user_id: uid('11111111-1111-4111-8111-111111111103'), decision: 'APPROVE', comment: 'Locked in!' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', user_id: ownerId, decision: 'APPROVE', comment: 'Confirmed.' },
      { squad_id: SQUAD_ID, proposal_id: '44444444-4444-4444-8444-444444444403', user_id: uid('11111111-1111-4111-8111-111111111102'), decision: 'APPROVE', comment: 'Confirmed.' },
    ],
    { onConflict: 'proposal_id,user_id' },
  );
  if (approvalsErr) throw approvalsErr;

  const { error: rubricErr } = await supabase.from('mock_rubrics').upsert(
    {
      id: '46464646-4646-4646-8646-464646464601',
      squad_id: SQUAD_ID,
      proposal_id: '44444444-4444-4444-8444-444444444403',
      author_id: ownerId,
      problem_solving_score: 5,
      communication_score: 5,
      code_quality_score: 4,
      technical_depth_score: 4,
      overall_recommendation: 'Strong Hire',
      strengths: 'Crisp breakdown of RSC streaming boundaries and edge caching trade-offs.',
      areas_to_improve: 'Mention fallback behavior explicitly earlier when discussing partial streaming failures.',
      notes: 'Great pacing for a 30-minute deep dive.',
    },
    { onConflict: 'proposal_id,author_id' },
  );
  if (rubricErr) throw rubricErr;

  // 8. 7 Interview Questions + Progress + Comments
  const { error: questionsErr } = await supabase.from('interview_questions').upsert(
    [
      {
        id: '55555555-5555-4555-8555-555555555501',
        squad_id: SQUAD_ID,
        created_by: ownerId,
        title: 'Idempotent Payment Webhook Deduplicator',
        prompt_markdown: 'Design and implement a concurrency-safe webhook processor that guarantees each `event_id` is applied **at most once** even under concurrent retries.',
        company: 'Stripe',
        linked_job_id: '33333333-3333-4333-8333-333333333301',
        round_type: 'System Design',
        difficulty: 'Medium',
        tags: ['Idempotency', 'PostgreSQL', 'Concurrency'],
        solution_markdown: '```sql\nINSERT INTO processed_events (event_id, payload_hash)\nVALUES ($1, $2)\nON CONFLICT (event_id) DO NOTHING\nRETURNING id;\n```',
        asked_at: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555502',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111103'),
        title: 'Parallel Courses with Cooldown Window',
        prompt_markdown: 'Given `n` tasks with prerequisite edges `prev -> next` and a minimum cooldown `k` slots between dependent batches, return the minimum total time units.',
        company: 'Anthropic',
        linked_job_id: '33333333-3333-4333-8333-333333333303',
        round_type: 'Technical',
        difficulty: 'Hard',
        tags: ['Graphs', 'Topological Sort', 'DP'],
        solution_markdown: '```python\n# Topological longest-path DP with + k + 1 transition\n```',
        asked_at: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555503',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111102'),
        title: 'Sliding Window Rate Limiter with Token Bucket',
        prompt_markdown: 'Implement `allowRequest(clientId, timestampMs)` enforcing `limit` requests per `windowMs`.',
        company: 'Vercel',
        linked_job_id: '33333333-3333-4333-8333-333333333302',
        round_type: 'OA',
        difficulty: 'Medium',
        tags: ['Sliding Window', 'Design', 'Queue'],
        solution_markdown: 'Maintain a per-client queue of timestamps and evict timestamps `<= nowMs - windowMs`.',
        asked_at: new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555504',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111104'),
        title: 'Tell Me About a Production Incident You Debugged Under Pressure',
        prompt_markdown: 'Walk through root-cause isolation, rollback vs forward-fix, and guardrails added afterward.',
        company: 'Supabase',
        linked_job_id: '33333333-3333-4333-8333-333333333304',
        round_type: 'Behavioral',
        difficulty: 'Easy',
        tags: ['STAR', 'Reliability', 'Ownership'],
        solution_markdown: 'Frame with **STAR**: Situation, Task, Action (`pg_stat_activity` + concurrent index), Result.',
        asked_at: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555505',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111105'),
        title: 'Merge K Sorted Time-Series Chunks',
        prompt_markdown: 'Merge `k` sorted `(timestamp, value)` streams where duplicate timestamps resolve to the latest stream index.',
        company: 'Datadog',
        linked_job_id: '33333333-3333-4333-8333-333333333305',
        round_type: 'OA',
        difficulty: 'Easy',
        tags: ['Heap', 'Merge', 'Streams'],
        solution_markdown: 'Use a min-heap keyed by `(timestamp, -streamIdx)`.',
        asked_at: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555506',
        squad_id: SQUAD_ID,
        created_by: uid('11111111-1111-4111-8111-111111111102'),
        title: 'CRDT Text Sequence Reconciliation (Fractional Indexing)',
        prompt_markdown: 'Explain how fractional indexing avoids renumbering siblings during concurrent insertions.',
        company: 'Figma',
        linked_job_id: '33333333-3333-4333-8333-333333333307',
        round_type: 'System Design',
        difficulty: 'Hard',
        tags: ['CRDT', 'Multiplayer', 'Data Structures'],
        solution_markdown: 'Variable-length base-62 lexicographic keys with `(clientId, lamportClock)` deterministic tie-breaking.',
        asked_at: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      },
      {
        id: '55555555-5555-4555-8555-555555555507',
        squad_id: SQUAD_ID,
        created_by: ownerId,
        title: 'LRU Cache with O(1) TTL Expiration',
        prompt_markdown: 'Implement an `LRUCache` supporting `get(key)` and `put(key, val, ttlMs)` in strict `O(1)` average time.',
        company: 'Tailscale',
        linked_job_id: '33333333-3333-4333-8333-333333333311',
        round_type: 'Technical',
        difficulty: 'Medium',
        tags: ['HashMap', 'Linked List', 'Caching'],
        solution_markdown: 'Combine hash map + doubly linked list with lazy expiration on `get`.',
        asked_at: new Date().toISOString().slice(0, 10),
      },
    ],
    { onConflict: 'id' },
  );
  if (questionsErr) throw questionsErr;

  const { error: qpErr } = await supabase.from('question_progress').upsert(
    [
      { squad_id: SQUAD_ID, question_id: '55555555-5555-4555-8555-555555555501', user_id: ownerId, status: 'SOLVED', is_bookmarked: true },
      { squad_id: SQUAD_ID, question_id: '55555555-5555-4555-8555-555555555502', user_id: uid('11111111-1111-4111-8111-111111111103'), status: 'SOLVED', is_bookmarked: true },
      { squad_id: SQUAD_ID, question_id: '55555555-5555-4555-8555-555555555502', user_id: ownerId, status: 'NEED_REVIEW', is_bookmarked: true },
      { squad_id: SQUAD_ID, question_id: '55555555-5555-4555-8555-555555555503', user_id: uid('11111111-1111-4111-8111-111111111102'), status: 'SOLVED', is_bookmarked: false },
    ],
    { onConflict: 'question_id,user_id' },
  );
  if (qpErr) throw qpErr;

  const { error: qcErr } = await supabase.from('question_comments').upsert(
    [
      {
        id: '56565656-5656-4656-8656-565656565601',
        squad_id: SQUAD_ID,
        question_id: '55555555-5555-4555-8555-555555555501',
        parent_comment_id: null,
        author_id: uid('11111111-1111-4111-8111-111111111104'),
        body: 'Worth mentioning `SELECT ... FOR UPDATE SKIP LOCKED` if a background worker sweeps stuck webhook rows.',
      },
      {
        id: '56565656-5656-4656-8656-565656565602',
        squad_id: SQUAD_ID,
        question_id: '55555555-5555-4555-8555-555555555501',
        parent_comment_id: '56565656-5656-4656-8656-565656565601',
        author_id: ownerId,
        body: 'Good call — interviewer specifically asked how dead-letter retries avoid double-claiming.',
      },
    ],
    { onConflict: 'id' },
  );
  if (qcErr) throw qcErr;

  // 9. Activity Events
  const { error: actErr } = await supabase.from('activity_events').upsert(
    [
      {
        id: '88888888-8888-4888-8888-888888888801',
        squad_id: SQUAD_ID,
        actor_id: ownerId,
        event_type: 'SQUAD_CREATED',
        entity_type: 'squad',
        entity_id: SQUAD_ID,
        metadata: { name: 'Seekrs Alpha — Summer 2026', targetPath: `/s/${SQUAD_ID}/jobs` },
        created_at: daysFromNow(-6),
      },
      {
        id: '88888888-8888-4888-8888-888888888803',
        squad_id: SQUAD_ID,
        actor_id: ownerId,
        event_type: 'JOB_POSTED',
        entity_type: 'job',
        entity_id: '33333333-3333-4333-8333-333333333301',
        metadata: { company: 'Stripe', title: 'Software Engineer Intern — Core Payments', targetPath: `/s/${SQUAD_ID}/jobs?job=33333333-3333-4333-8333-333333333301` },
        created_at: daysFromNow(-5),
      },
      {
        id: '88888888-8888-4888-8888-888888888809',
        squad_id: SQUAD_ID,
        actor_id: ownerId,
        event_type: 'RESUME_UPLOADED',
        entity_type: 'resume',
        entity_id: ownerId,
        metadata: { fileName: 'alex-chen-resume.pdf', targetPath: `/s/${SQUAD_ID}/roster?member=${ownerId}` },
        created_at: daysFromNow(-2),
      },
      {
        id: '88888888-8888-4888-8888-888888888814',
        squad_id: SQUAD_ID,
        actor_id: uid('11111111-1111-4111-8111-111111111103'),
        event_type: 'MOCK_LOCKED',
        entity_type: 'mock_proposal',
        entity_id: '44444444-4444-4444-8444-444444444402',
        metadata: { title: 'Graphs & Topological Sort Speed Drill', targetPath: `/s/${SQUAD_ID}/mocks?mock=44444444-4444-4444-8444-444444444402` },
        created_at: hoursFromNow(-6),
      },
      {
        id: '88888888-8888-4888-8888-888888888815',
        squad_id: SQUAD_ID,
        actor_id: uid('11111111-1111-4111-8111-111111111105'),
        event_type: 'JOB_OFFER_CELEBRATION',
        entity_type: 'job',
        entity_id: '33333333-3333-4333-8333-333333333301',
        metadata: { company: 'Stripe', title: 'Software Engineer Intern — Core Payments', status: 'Offer', targetPath: `/s/${SQUAD_ID}/jobs?job=33333333-3333-4333-8333-333333333301` },
        created_at: hoursFromNow(-3),
      },
    ],
    { onConflict: 'id' },
  );
  if (actErr) throw actErr;

  console.log('✅ Seeded Seekrs Alpha (invite code: SEEKRS26) idempotently.');
}

main().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
