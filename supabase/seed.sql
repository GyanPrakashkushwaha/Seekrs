-- supabase/seed.sql
-- One-time idempotent mock data seed for Seekrs (compatible with Supabase SQL Editor, `supabase db reset`, and local PG16)
-- Deterministic UUIDs and @seed.seekrs.app emails avoid colliding with real users.

BEGIN;

-- ============================================================================
-- 1. Seed Auth Users (triggers handle_new_user -> public.profiles)
-- ============================================================================
INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'alex@seed.seekrs.app', '{"full_name":"Alex Chen","avatar_url":"https://api.dicebear.com/9.x/initials/svg?seed=Alex%20Chen"}'::jsonb, now()),
  ('11111111-1111-4111-8111-111111111102', 'maya@seed.seekrs.app', '{"full_name":"Maya Patel","avatar_url":"https://api.dicebear.com/9.x/initials/svg?seed=Maya%20Patel"}'::jsonb, now()),
  ('11111111-1111-4111-8111-111111111103', 'jordan@seed.seekrs.app', '{"full_name":"Jordan Kim","avatar_url":"https://api.dicebear.com/9.x/initials/svg?seed=Jordan%20Kim"}'::jsonb, now()),
  ('11111111-1111-4111-8111-111111111104', 'priya@seed.seekrs.app', '{"full_name":"Priya Nair","avatar_url":"https://api.dicebear.com/9.x/initials/svg?seed=Priya%20Nair"}'::jsonb, now()),
  ('11111111-1111-4111-8111-111111111105', 'sam@seed.seekrs.app', '{"full_name":"Sam Rivera","avatar_url":"https://api.dicebear.com/9.x/initials/svg?seed=Sam%20Rivera"}'::jsonb, now())
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 2. Enrich Profiles Idempotently
-- ============================================================================
INSERT INTO public.profiles (
  id, display_name, avatar_url, bio, target_roles, graduation_window, timezone,
  github_url, linkedin_url, leetcode_url, portfolio_url, other_url
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'Alex Chen',
    'https://api.dicebear.com/9.x/initials/svg?seed=Alex%20Chen',
    'Systems & backend engineer focused on distributed storage, Go/Rust, and high-throughput APIs.',
    ARRAY['Backend SWE', 'Distributed Systems', 'Infrastructure Intern'],
    'May 2026',
    'America/Los_Angeles',
    'https://github.com/alexchen-dev',
    'https://linkedin.com/in/alexchen-dev',
    'https://leetcode.com/u/alexchen',
    'https://alexchen.dev',
    NULL
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'Maya Patel',
    'https://api.dicebear.com/9.x/initials/svg?seed=Maya%20Patel',
    'Full-stack product engineer building TypeScript/React apps and ML developer tooling.',
    ARRAY['Full-Stack SWE', 'Product Engineer', 'Frontend Intern'],
    'May 2026',
    'America/New_York',
    'https://github.com/mayapatel-eng',
    'https://linkedin.com/in/mayapatel-eng',
    'https://leetcode.com/u/mayapatel',
    'https://mayapatel.io',
    NULL
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'Jordan Kim',
    'https://api.dicebear.com/9.x/initials/svg?seed=Jordan%20Kim',
    'CS grad student researching LLM inference optimization, CUDA kernels, and vector indexing.',
    ARRAY['ML Engineer', 'Applied AI Intern', 'Systems SWE'],
    'Dec 2026',
    'America/Chicago',
    'https://github.com/jordankim-ml',
    'https://linkedin.com/in/jordankim-ml',
    'https://leetcode.com/u/jordankim',
    'https://jordankim.ai',
    'https://x.com/jordankim_ml'
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    'Priya Nair',
    'https://api.dicebear.com/9.x/initials/svg?seed=Priya%20Nair',
    'Platform & SRE enthusiast automating Kubernetes pipelines, observability, and cloud security.',
    ARRAY['Platform Engineer', 'Cloud Security', 'Backend SWE'],
    'Jun 2026',
    'Europe/London',
    'https://github.com/priyanair-ops',
    'https://linkedin.com/in/priyanair-ops',
    'https://leetcode.com/u/priyanair',
    NULL,
    NULL
  ),
  (
    '11111111-1111-4111-8111-111111111105',
    'Sam Rivera',
    'https://api.dicebear.com/9.x/initials/svg?seed=Sam%20Rivera',
    'Fintech & low-latency C++/Python builder preparing for quant dev and backend roles.',
    ARRAY['Quant Dev', 'Core Backend', 'SWE New Grad'],
    'May 2026',
    'UTC',
    'https://github.com/samrivera-io',
    'https://linkedin.com/in/samrivera-io',
    'https://leetcode.com/u/samrivera',
    'https://samrivera.dev',
    NULL
  )
ON CONFLICT (id) DO UPDATE SET
  display_name = CASE WHEN public.profiles.display_name = '' THEN EXCLUDED.display_name ELSE public.profiles.display_name END,
  bio = CASE WHEN public.profiles.bio = '' THEN EXCLUDED.bio ELSE public.profiles.bio END,
  target_roles = CASE WHEN cardinality(public.profiles.target_roles) = 0 THEN EXCLUDED.target_roles ELSE public.profiles.target_roles END,
  graduation_window = CASE WHEN public.profiles.graduation_window = '' THEN EXCLUDED.graduation_window ELSE public.profiles.graduation_window END,
  timezone = CASE WHEN public.profiles.timezone = 'UTC' AND EXCLUDED.timezone <> 'UTC' THEN EXCLUDED.timezone ELSE public.profiles.timezone END,
  github_url = COALESCE(public.profiles.github_url, EXCLUDED.github_url),
  linkedin_url = COALESCE(public.profiles.linkedin_url, EXCLUDED.linkedin_url),
  leetcode_url = COALESCE(public.profiles.leetcode_url, EXCLUDED.leetcode_url),
  portfolio_url = COALESCE(public.profiles.portfolio_url, EXCLUDED.portfolio_url),
  other_url = COALESCE(public.profiles.other_url, EXCLUDED.other_url);

-- ============================================================================
-- 3. Seed Squad & Memberships (Invite Code: SEEKRS26)
-- ============================================================================
INSERT INTO public.squads (id, name, target_season, role_focus, invite_code, created_by)
VALUES (
  '22222222-2222-4222-8222-222222222201',
  'Seekrs Alpha — Summer 2026',
  'Summer 2026 Internships & New Grad',
  'SWE / Systems / ML / Product',
  'SEEKRS26',
  '11111111-1111-4111-8111-111111111101'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.squad_members (
  squad_id, user_id, role, resume_path, resume_file_name, resume_size_bytes, resume_updated_at
)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'owner',
    '22222222-2222-4222-8222-222222222201/11111111-1111-4111-8111-111111111101/alex-chen-resume.pdf',
    'alex-chen-resume.pdf',
    685,
    now() - interval '2 days'
  ),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'member', NULL, NULL, NULL, NULL),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111103', 'member', NULL, NULL, NULL, NULL),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111104', 'member', NULL, NULL, NULL, NULL),
  ('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111105', 'member', NULL, NULL, NULL, NULL)
ON CONFLICT (squad_id, user_id) DO NOTHING;

-- Sample Resume storage metadata entry (binary uploaded via `npm run seed:dev`)
INSERT INTO storage.objects (bucket_id, name, owner, metadata)
VALUES (
  'resumes',
  '22222222-2222-4222-8222-222222222201/11111111-1111-4111-8111-111111111101/alex-chen-resume.pdf',
  '11111111-1111-4111-8111-111111111101',
  '{"mimetype":"application/pdf","size":685}'::jsonb
)
ON CONFLICT (bucket_id, name) DO NOTHING;

-- ============================================================================
-- 4. External Stats Cache (6h+ TTL GitHub & LeetCode telemetry)
-- ============================================================================
INSERT INTO public.external_stats_cache (
  id, squad_id, user_id, provider, username, stats, fetch_status, fetched_at, expires_at
)
VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'github',
    'alexchen-dev',
    '{"publicRepos":34,"followers":182,"topLanguages":["Go","Rust","TypeScript"],"recentStars":415}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'leetcode',
    'alexchen',
    '{"totalSolved":318,"easy":102,"medium":168,"hard":48,"ranking":24180}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666603',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'github',
    'mayapatel-eng',
    '{"publicRepos":28,"followers":240,"topLanguages":["TypeScript","Python","CSS"],"recentStars":520}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666604',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'leetcode',
    'mayapatel',
    '{"totalSolved":245,"easy":95,"medium":124,"hard":26,"ranking":41900}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666605',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    'github',
    'jordankim-ml',
    '{"publicRepos":19,"followers":130,"topLanguages":["Python","C++","CUDA"],"recentStars":290}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666606',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111104',
    'github',
    'priyanair-ops',
    '{"publicRepos":22,"followers":96,"topLanguages":["Go","HCL","Shell"],"recentStars":140}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  ),
  (
    '66666666-6666-4666-8666-666666666607',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111105',
    'leetcode',
    'samrivera',
    '{"totalSolved":412,"easy":110,"medium":214,"hard":88,"ranking":11250}'::jsonb,
    'ok',
    now(),
    now() + interval '6 hours'
  )
ON CONFLICT (squad_id, user_id, provider) DO NOTHING;

-- ============================================================================
-- 5. Resume Feedback Comments (mix of OPEN & RESOLVED)
-- ============================================================================
INSERT INTO public.resume_comments (
  id, squad_id, target_user_id, author_id, anchor_section, page_number, body, status, resolved_by, resolved_at, created_at
)
VALUES
  (
    '77777777-7777-4777-8777-777777777701',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111102',
    'Experience',
    1,
    'Quantify the p99 latency drop on the Raft log compaction bullet (e.g., 42ms -> 11ms).',
    'OPEN',
    NULL,
    NULL,
    now() - interval '36 hours'
  ),
  (
    '77777777-7777-4777-8777-777777777702',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111103',
    'Projects',
    1,
    'Add a direct GitHub link and benchmark throughput numbers for your distributed KV store.',
    'OPEN',
    NULL,
    NULL,
    now() - interval '24 hours'
  ),
  (
    '77777777-7777-4777-8777-777777777703',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111104',
    'Skills',
    1,
    'Move PostgreSQL & Kubernetes earlier in the backend stack line so ATS parsers catch them first.',
    'RESOLVED',
    '11111111-1111-4111-8111-111111111101',
    now() - interval '14 hours',
    now() - interval '28 hours'
  ),
  (
    '77777777-7777-4777-8777-777777777704',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111105',
    'Formatting',
    1,
    'Tighten top header margin by 4px so the bottom Education line stays comfortably on 1 page.',
    'RESOLVED',
    '11111111-1111-4111-8111-111111111101',
    now() - interval '10 hours',
    now() - interval '20 hours'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 6. 11 Job Opportunities + Pins + Upvotes + Per-Member Statuses
-- ============================================================================
INSERT INTO public.jobs (
  id, squad_id, created_by, url, normalized_url, company, title, location, work_mode, compensation, deadline_at, notes, tags, created_at
)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'https://stripe.com/jobs/listing/swe-intern-backend/101',
    'https://stripe.com/jobs/listing/swe-intern-backend/101',
    'Stripe',
    'Software Engineer Intern — Core Payments',
    'San Francisco, CA',
    'Hybrid',
    '$62/hr + $2.5k housing',
    now() + interval '18 hours',
    'Priority referral available through Alex. Focus on idempotency keys & SQL consistency.',
    ARRAY['Backend', 'Distributed Systems', 'Referral'],
    now() - interval '6 days'
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'https://vercel.com/careers/product-engineer-intern',
    'https://vercel.com/careers/product-engineer-intern',
    'Vercel',
    'Product Engineer Intern (Next.js Runtime)',
    'Remote (US/EU)',
    'Remote',
    '$58/hr',
    now() + interval '36 hours',
    'Portfolio + open-source PR links strongly encouraged in the application form.',
    ARRAY['Frontend', 'Next.js', 'TypeScript'],
    now() - interval '5 days'
  ),
  (
    '33333333-3333-4333-8333-333333333303',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    'https://www.anthropic.com/careers/swe-intern-inference',
    'https://anthropic.com/careers/swe-intern-inference',
    'Anthropic',
    'Systems SWE Intern — Inference Kernels',
    'San Francisco, CA',
    'Onsite',
    '$68/hr + relocation',
    now() + interval '4 days',
    'Strong focus on Python/C++ profiling, batching, and distributed GPU scheduling.',
    ARRAY['ML Systems', 'C++', 'Python'],
    now() - interval '5 days'
  ),
  (
    '33333333-3333-4333-8333-333333333304',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111104',
    'https://supabase.com/careers/postgres-cloud-intern',
    'https://supabase.com/careers/postgres-cloud-intern',
    'Supabase',
    'Database Platform Engineer Intern',
    'Remote (Global)',
    'Remote',
    '$55/hr',
    now() + interval '6 days',
    'Great overlap with our Postgres RLS & connection pooling study notes.',
    ARRAY['PostgreSQL', 'Go', 'Cloud'],
    now() - interval '4 days'
  ),
  (
    '33333333-3333-4333-8333-333333333305',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111105',
    'https://www.datadoghq.com/careers/swe-new-grad-timeseries',
    'https://datadoghq.com/careers/swe-new-grad-timeseries',
    'Datadog',
    'Software Engineer — Time-Series Storage',
    'New York, NY',
    'Hybrid',
    '$165k base + equity',
    now() + interval '9 days',
    'Take-home / OA tests concurrent Go channels and memory-mapped ring buffers.',
    ARRAY['Go', 'Storage', 'New Grad'],
    now() - interval '4 days'
  ),
  (
    '33333333-3333-4333-8333-333333333306',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'https://linear.app/careers/fullstack-product-eng',
    'https://linear.app/careers/fullstack-product-eng',
    'Linear',
    'Full-Stack Sync Engine Engineer',
    'Remote',
    'Remote',
    '$170k + equity',
    now() + interval '11 days',
    'Zero-latency sync architecture, IndexedDB, and keyboard-first UX craft.',
    ARRAY['TypeScript', 'Sync', 'Product'],
    now() - interval '3 days'
  ),
  (
    '33333333-3333-4333-8333-333333333307',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'https://www.figma.com/careers/swe-intern-multiplayer',
    'https://figma.com/careers/swe-intern-multiplayer',
    'Figma',
    'Software Engineer Intern — Multiplayer',
    'San Francisco, CA',
    'Hybrid',
    '$60/hr + housing',
    now() + interval '13 days',
    'CRDTs, WebSockets, and collaborative state reconciliation.',
    ARRAY['CRDT', 'WebSockets', 'TypeScript'],
    now() - interval '3 days'
  ),
  (
    '33333333-3333-4333-8333-333333333308',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111104',
    'https://www.cloudflare.com/careers/systems-intern-edge',
    'https://cloudflare.com/careers/systems-intern-edge',
    'Cloudflare',
    'Systems Engineer Intern — Edge Proxy',
    'London, UK',
    'Hybrid',
    '£48k pro-rata',
    now() + interval '21 days',
    'Rust / Pingora HTTP proxy internals and anycast routing.',
    ARRAY['Rust', 'Networking', 'London'],
    now() - interval '2 days'
  ),
  (
    '33333333-3333-4333-8333-333333333309',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111105',
    'https://ramp.com/careers/backend-swe-new-grad',
    'https://ramp.com/careers/backend-swe-new-grad',
    'Ramp',
    'Backend Software Engineer — Ledger',
    'New York, NY',
    'Onsite',
    '$180k + bonus',
    NULL,
    'Rolling review — apply early. Python + Elixir + double-entry accounting.',
    ARRAY['Fintech', 'Python', 'New Grad'],
    now() - interval '2 days'
  ),
  (
    '33333333-3333-4333-8333-333333333310',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    'https://scale.com/careers/ml-infra-intern',
    'https://scale.com/careers/ml-infra-intern',
    'Scale AI',
    'ML Infrastructure Intern',
    'San Francisco, CA',
    'Onsite',
    '$59/hr',
    now() - interval '2 days',
    'Early-bird batch closed; keep open for spring re-opening notes.',
    ARRAY['ML Infra', 'Kubernetes'],
    now() - interval '7 days'
  ),
  (
    '33333333-3333-4333-8333-333333333311',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'https://tailscale.com/careers/control-plane-swe',
    'https://tailscale.com/careers/control-plane-swe',
    'Tailscale',
    'Control Plane Engineer Intern',
    'Remote',
    'Remote',
    '$56/hr',
    now() + interval '5 days',
    'Go + SQLite/Postgres control plane coordination & WireGuard ACLs.',
    ARRAY['Go', 'Security', 'Remote'],
    now() - interval '1 day'
  )
ON CONFLICT (id) DO NOTHING;

-- 3 Pinned Priorities
INSERT INTO public.job_pins (id, squad_id, job_id, pinned_by, pin_order)
VALUES
  ('34343434-3434-4434-8434-343434343401', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111101', 1),
  ('34343434-3434-4434-8434-343434343402', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111102', 2),
  ('34343434-3434-4434-8434-343434343403', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333303', '11111111-1111-4111-8111-111111111103', 3)
ON CONFLICT (job_id) DO NOTHING;

-- Upvotes
INSERT INTO public.job_upvotes (squad_id, job_id, user_id)
VALUES
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111101'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111102'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111103'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111105'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111101'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111102'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333303', '11111111-1111-4111-8111-111111111103'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333303', '11111111-1111-4111-8111-111111111104'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333306', '11111111-1111-4111-8111-111111111102'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333306', '11111111-1111-4111-8111-111111111101')
ON CONFLICT (job_id, user_id) DO NOTHING;

-- Per-Member Status Matrix (includes Interview & Offer!)
INSERT INTO public.job_member_statuses (squad_id, job_id, user_id, status)
VALUES
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111101', 'Interview'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111102', 'OA'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111103', 'Applied'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111105', 'Offer'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111102', 'Interview'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111101', 'Applied'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333303', '11111111-1111-4111-8111-111111111103', 'OA'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333304', '11111111-1111-4111-8111-111111111104', 'Interview'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333305', '11111111-1111-4111-8111-111111111105', 'Applied'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333306', '11111111-1111-4111-8111-111111111102', 'Offer'),
  ('22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333310', '11111111-1111-4111-8111-111111111103', 'Rejected')
ON CONFLICT (job_id, user_id) DO NOTHING;

-- ============================================================================
-- 7. 3 Mock Proposals (PROPOSED, LOCKED, COMPLETED w/ Rubric)
-- ============================================================================
INSERT INTO public.mock_proposals (
  id, squad_id, created_by, title, focus_topic, linked_job_id, interviewer_id, interviewee_id,
  observer_ids, duration_minutes, meeting_link, status, locked_slot_id, locked_at, version
)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'Stripe Payment Ledger System Design',
    'System Design',
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111101',
    ARRAY['11111111-1111-4111-8111-111111111104']::uuid[],
    60,
    'https://meet.google.com/seekrs-sys-design',
    'PROPOSED',
    NULL,
    NULL,
    1
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    'Graphs & Topological Sort Speed Drill',
    'DSA',
    '33333333-3333-4333-8333-333333333303',
    '11111111-1111-4111-8111-111111111105',
    '11111111-1111-4111-8111-111111111103',
    '{}'::uuid[],
    45,
    'https://meet.google.com/seekrs-dsa-graphs',
    'PROPOSED',
    NULL,
    NULL,
    1
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'Vercel Product & Resume Deep Dive',
    'Resume Grill',
    '33333333-3333-4333-8333-333333333302',
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111102',
    ARRAY['11111111-1111-4111-8111-111111111103']::uuid[],
    30,
    'https://meet.google.com/seekrs-resume-grill',
    'PROPOSED',
    NULL,
    NULL,
    1
  )
ON CONFLICT (id) DO NOTHING;

-- Mock Slots
INSERT INTO public.mock_slots (id, squad_id, proposal_id, slot_order, starts_at, ends_at)
VALUES
  ('45454545-4545-4545-8545-454545454501', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', 1, now() + interval '2 days', now() + interval '2 days 1 hour'),
  ('45454545-4545-4545-8545-454545454502', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', 2, now() + interval '3 days', now() + interval '3 days 1 hour'),
  ('45454545-4545-4545-8545-454545454503', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', 3, now() + interval '4 days', now() + interval '4 days 1 hour'),
  ('45454545-4545-4545-8545-454545454504', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', 1, now() + interval '1 day', now() + interval '1 day 45 minutes'),
  ('45454545-4545-4545-8545-454545454505', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', 2, now() + interval '2 days', now() + interval '2 days 45 minutes'),
  ('45454545-4545-4545-8545-454545454506', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', 1, now() - interval '3 days', now() - interval '3 days' + interval '30 minutes'),
  ('45454545-4545-4545-8545-454545454507', '22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', 2, now() - interval '2 days', now() - interval '2 days' + interval '30 minutes')
ON CONFLICT (id) DO NOTHING;

-- Transition Mock #2 -> LOCKED and Mock #3 -> COMPLETED idempotently
UPDATE public.mock_proposals
SET
  status = 'LOCKED',
  locked_slot_id = '45454545-4545-4545-8545-454545454504',
  locked_at = now() - interval '6 hours',
  version = 2
WHERE id = '44444444-4444-4444-8444-444444444402'
  AND locked_slot_id IS NULL;

UPDATE public.mock_proposals
SET
  status = 'COMPLETED',
  locked_slot_id = '45454545-4545-4545-8545-454545454506',
  locked_at = now() - interval '4 days',
  version = 2
WHERE id = '44444444-4444-4444-8444-444444444403'
  AND locked_slot_id IS NULL;

-- Slot Availability
INSERT INTO public.mock_slot_availability (squad_id, proposal_id, slot_id, user_id, status)
VALUES
  -- Proposal 1 (PROPOSED: Slot 1 is 100% overlap; Slot 2 partial; ready for Maya to click Approve)
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454501', '11111111-1111-4111-8111-111111111101', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454501', '11111111-1111-4111-8111-111111111102', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454502', '11111111-1111-4111-8111-111111111101', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454502', '11111111-1111-4111-8111-111111111102', 'UNAVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454503', '11111111-1111-4111-8111-111111111101', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '45454545-4545-4545-8545-454545454503', '11111111-1111-4111-8111-111111111102', 'AVAILABLE'),
  -- Proposal 2 (LOCKED)
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', '45454545-4545-4545-8545-454545454504', '11111111-1111-4111-8111-111111111105', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', '45454545-4545-4545-8545-454545454504', '11111111-1111-4111-8111-111111111103', 'AVAILABLE'),
  -- Proposal 3 (COMPLETED)
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', '45454545-4545-4545-8545-454545454506', '11111111-1111-4111-8111-111111111101', 'AVAILABLE'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', '45454545-4545-4545-8545-454545454506', '11111111-1111-4111-8111-111111111102', 'AVAILABLE')
ON CONFLICT (slot_id, user_id) DO NOTHING;

-- Approvals
INSERT INTO public.mock_approvals (squad_id, proposal_id, user_id, decision, comment)
VALUES
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444401', '11111111-1111-4111-8111-111111111101', 'APPROVE', 'Slot 1 or 3 works cleanly for PST.'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', '11111111-1111-4111-8111-111111111105', 'APPROVE', 'Ready with two hard graph problems.'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444402', '11111111-1111-4111-8111-111111111103', 'APPROVE', 'Locked in!'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', '11111111-1111-4111-8111-111111111101', 'APPROVE', 'Confirmed.'),
  ('22222222-2222-4222-8222-222222222201', '44444444-4444-4444-8444-444444444403', '11111111-1111-4111-8111-111111111102', 'APPROVE', 'Confirmed.')
ON CONFLICT (proposal_id, user_id) DO NOTHING;

-- Completed Mock Rubric Scorecard
INSERT INTO public.mock_rubrics (
  id, squad_id, proposal_id, author_id, problem_solving_score, communication_score,
  code_quality_score, technical_depth_score, overall_recommendation, strengths, areas_to_improve, notes
)
VALUES (
  '46464646-4646-4646-8646-464646464601',
  '22222222-2222-4222-8222-222222222201',
  '44444444-4444-4444-8444-444444444403',
  '11111111-1111-4111-8111-111111111101',
  5, 5, 4, 4,
  'Strong Hire',
  'Crisp breakdown of RSC streaming boundaries, trade-offs on edge caching, and strong concrete metrics on bundle size reduction.',
  'Mention fallback behavior explicitly earlier when discussing partial streaming failures.',
  'Great pacing for a 30-minute deep dive.'
)
ON CONFLICT (proposal_id, author_id) DO NOTHING;

-- ============================================================================
-- 8. 7 Interview Questions + Progress + Threaded Comments
-- ============================================================================
INSERT INTO public.interview_questions (
  id, squad_id, created_by, title, prompt_markdown, company, linked_job_id,
  round_type, difficulty, tags, solution_markdown, asked_at, created_at
)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'Idempotent Payment Webhook Deduplicator',
    E'Design and implement a concurrency-safe webhook processor that guarantees each `event_id` is applied **at most once** even under concurrent retries and partial DB failures.\n\n- Handle out-of-order deliveries\n- Explain SQL isolation level choices',
    'Stripe',
    '33333333-3333-4333-8333-333333333301',
    'System Design',
    'Medium',
    ARRAY['Idempotency', 'PostgreSQL', 'Concurrency'],
    E'Use a unique constraint on `(provider, event_id)` inside the same ACID transaction as the ledger write:\n\n```sql\nINSERT INTO processed_events (event_id, payload_hash)\nVALUES ($1, $2)\nON CONFLICT (event_id) DO NOTHING\nRETURNING id;\n```\n\nIf `0` rows return, acknowledge `200 OK` immediately without mutating balances.',
    CURRENT_DATE - 3,
    now() - interval '3 days'
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111103',
    'Parallel Courses with Cooldown Window',
    E'Given `n` tasks with prerequisite edges `prev -> next` and a minimum cooldown `k` slots between dependent batches, return the minimum total time units to finish all tasks.',
    'Anthropic',
    '33333333-3333-4333-8333-333333333303',
    'Technical',
    'Hard',
    ARRAY['Graphs', 'Topological Sort', 'DP'],
    E'Compute longest-path DP over Kahn''s topological order:\n\n```python\nfrom collections import deque\n\ndef min_completion_time(n: int, edges: list[tuple[int, int]], k: int) -> int:\n    indeg = [0] * n\n    adj = [[] for _ in range(n)]\n    for u, v in edges:\n        adj[u].append(v)\n        indeg[v] += 1\n    dp = [1] * n\n    q = deque(i for i in range(n) if indeg[i] == 0)\n    while q:\n        u = q.popleft()\n        for v in adj[u]:\n            dp[v] = max(dp[v], dp[u] + k + 1)\n            indeg[v] -= 1\n            if indeg[v] == 0:\n                q.append(v)\n    return max(dp, default=0)\n```',
    CURRENT_DATE - 2,
    now() - interval '2 days'
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'Sliding Window Rate Limiter with Token Bucket',
    E'Implement an `allowRequest(clientId, timestampMs)` method enforcing `limit` requests per `windowMs` with O(1) amortized memory cleanup.',
    'Vercel',
    '33333333-3333-4333-8333-333333333302',
    'OA',
    'Medium',
    ARRAY['Sliding Window', 'Design', 'Queue'],
    E'Maintain a per-client ring buffer / deque of timestamps:\n\n```ts\nexport class RateLimiter {\n  private hits = new Map<string, number[]>();\n  constructor(private limit: number, private windowMs: number) {}\n\n  allow(clientId: string, nowMs: number): boolean {\n    const queue = this.hits.get(clientId) ?? [];\n    while (queue.length > 0 && queue[0]! <= nowMs - this.windowMs) queue.shift();\n    if (queue.length >= this.limit) return false;\n    queue.push(nowMs);\n    this.hits.set(clientId, queue);\n    return true;\n  }\n}\n```',
    CURRENT_DATE - 4,
    now() - interval '4 days'
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111104',
    'Tell Me About a Production Incident You Debugged Under Pressure',
    E'Walk through a time a deployment or migration degraded latency or correctness. Focus on **root-cause isolation**, **rollback vs forward-fix**, and **guardrails added afterward**.',
    'Supabase',
    '33333333-3333-4333-8333-333333333304',
    'Behavioral',
    'Easy',
    ARRAY['STAR', 'Reliability', 'Ownership'],
    E'Structure with **STAR**:\n1. **Situation**: Connection pool exhaustion after an unindexed RLS policy query.\n2. **Task**: Restore p95 < 100ms within 15 minutes.\n3. **Action**: Captured `pg_stat_activity`, applied `CONCURRENTLY` composite index, added query plan regression check in CI.\n4. **Result**: Cut CPU from 94% to 18% and zero recurrence.',
    CURRENT_DATE - 5,
    now() - interval '5 days'
  ),
  (
    '55555555-5555-4555-8555-555555555505',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111105',
    'Merge K Sorted Time-Series Chunks',
    E'Merge `k` sorted `(timestamp, value)` streams into a single deduplicated stream where duplicate timestamps resolve to the **latest** stream index.',
    'Datadog',
    '33333333-3333-4333-8333-333333333305',
    'OA',
    'Easy',
    ARRAY['Heap', 'Merge', 'Streams'],
    E'Push `(timestamp, -streamIdx, value)` into a min-heap so higher `streamIdx` wins ties, and skip consecutive equal timestamps during pop.',
    CURRENT_DATE - 1,
    now() - interval '1 day'
  ),
  (
    '55555555-5555-4555-8555-555555555506',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111102',
    'CRDT Text Sequence Reconciliation (RGA / Fractional Indexing)',
    E'Explain how fractional indexing avoids renumbering all siblings during concurrent insertions in a multiplayer board, and what happens when keys collide.',
    'Figma',
    '33333333-3333-4333-8333-333333333307',
    'System Design',
    'Hard',
    ARRAY['CRDT', 'Multiplayer', 'Data Structures'],
    E'Use variable-length base-62 lexicographic strings (`generateKeyBetween(a, b)`) with deterministic `(clientId, lamportClock)` tie-breaking when two peers insert at the exact same midpoint.',
    CURRENT_DATE - 1,
    now() - interval '18 hours'
  ),
  (
    '55555555-5555-4555-8555-555555555507',
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'LRU Cache with O(1) TTL Expiration',
    E'Implement an `LRUCache` supporting `get(key)` and `put(key, val, ttlMs)` in strict `O(1)` average time.',
    'Tailscale',
    '33333333-3333-4333-8333-333333333311',
    'Technical',
    'Medium',
    ARRAY['HashMap', 'Linked List', 'Caching'],
    E'Combine a hash map with a doubly linked list for LRU order and lazy expiration check on `get` + periodic tail sweep on capacity overflow.',
    CURRENT_DATE,
    now() - interval '8 hours'
  )
ON CONFLICT (id) DO NOTHING;

-- Per-Member Question Progress
INSERT INTO public.question_progress (squad_id, question_id, user_id, status, is_bookmarked)
VALUES
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555501', '11111111-1111-4111-8111-111111111101', 'SOLVED', true),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555501', '11111111-1111-4111-8111-111111111102', 'SOLVED', false),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555502', '11111111-1111-4111-8111-111111111103', 'SOLVED', true),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555502', '11111111-1111-4111-8111-111111111101', 'NEED_REVIEW', true),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555503', '11111111-1111-4111-8111-111111111102', 'SOLVED', false),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555504', '11111111-1111-4111-8111-111111111104', 'SOLVED', false),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555505', '11111111-1111-4111-8111-111111111105', 'SOLVED', true),
  ('22222222-2222-4222-8222-222222222201', '55555555-5555-4555-8555-555555555506', '11111111-1111-4111-8111-111111111101', 'NEED_REVIEW', false)
ON CONFLICT (question_id, user_id) DO NOTHING;

-- Threaded Question Comments
INSERT INTO public.question_comments (id, squad_id, question_id, parent_comment_id, author_id, body, created_at)
VALUES
  (
    '56565656-5656-4656-8656-565656565601',
    '22222222-2222-4222-8222-222222222201',
    '55555555-5555-4555-8555-555555555501',
    NULL,
    '11111111-1111-4111-8111-111111111104',
    'Worth mentioning `SELECT ... FOR UPDATE SKIP LOCKED` if a background worker sweeps stuck webhook rows.',
    now() - interval '2 days'
  ),
  (
    '56565656-5656-4656-8656-565656565602',
    '22222222-2222-4222-8222-222222222201',
    '55555555-5555-4555-8555-555555555501',
    '56565656-5656-4656-8656-565656565601',
    '11111111-1111-4111-8111-111111111101',
    'Good call — interviewer specifically asked how dead-letter retries avoid double-claiming.',
    now() - interval '36 hours'
  ),
  (
    '56565656-5656-4656-8656-565656565603',
    '22222222-2222-4222-8222-222222222201',
    '55555555-5555-4555-8555-555555555502',
    NULL,
    '11111111-1111-4111-8111-111111111105',
    'Remember to guard against cycles if the input graph is not guaranteed to be a DAG!',
    now() - interval '12 hours'
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 9. 16 Chronological Activity Events (Squad Pulse Feed & Weekly Momentum)
-- ============================================================================
INSERT INTO public.activity_events (id, squad_id, actor_id, event_type, entity_type, entity_id, metadata, created_at)
VALUES
  ('88888888-8888-4888-8888-888888888801', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'SQUAD_CREATED', 'squad', '22222222-2222-4222-8222-222222222201', '{"name":"Seekrs Alpha — Summer 2026","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs"}'::jsonb, now() - interval '6 days'),
  ('88888888-8888-4888-8888-888888888802', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'MEMBER_JOINED', 'squad', '22222222-2222-4222-8222-222222222201', '{"squadName":"Seekrs Alpha — Summer 2026","targetPath":"/s/22222222-2222-4222-8222-222222222201/roster?member=11111111-1111-4111-8111-111111111102"}'::jsonb, now() - interval '5 days 22 hours'),
  ('88888888-8888-4888-8888-888888888803', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'JOB_POSTED', 'job', '33333333-3333-4333-8333-333333333301', '{"company":"Stripe","title":"Software Engineer Intern — Core Payments","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333301"}'::jsonb, now() - interval '5 days 12 hours'),
  ('88888888-8888-4888-8888-888888888804', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'JOB_PINNED', 'job', '33333333-3333-4333-8333-333333333301', '{"company":"Stripe","title":"Software Engineer Intern — Core Payments","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333301"}'::jsonb, now() - interval '5 days 10 hours'),
  ('88888888-8888-4888-8888-888888888805', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'JOB_POSTED', 'job', '33333333-3333-4333-8333-333333333302', '{"company":"Vercel","title":"Product Engineer Intern (Next.js Runtime)","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333302"}'::jsonb, now() - interval '4 days 18 hours'),
  ('88888888-8888-4888-8888-888888888806', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111103', 'JOB_POSTED', 'job', '33333333-3333-4333-8333-333333333303', '{"company":"Anthropic","title":"Systems SWE Intern — Inference Kernels","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333303"}'::jsonb, now() - interval '4 days 10 hours'),
  ('88888888-8888-4888-8888-888888888807', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'MOCK_RUBRIC_SUBMITTED', 'mock_proposal', '44444444-4444-4444-8444-444444444403', '{"title":"Vercel Product & Resume Deep Dive","recommendation":"Strong Hire","targetPath":"/s/22222222-2222-4222-8222-222222222201/mocks?mock=44444444-4444-4444-8444-444444444403"}'::jsonb, now() - interval '3 days'),
  ('88888888-8888-4888-8888-888888888808', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'QUESTION_POSTED', 'interview_question', '55555555-5555-4555-8555-555555555501', '{"title":"Idempotent Payment Webhook Deduplicator","company":"Stripe","targetPath":"/s/22222222-2222-4222-8222-222222222201/questions?q=55555555-5555-4555-8555-555555555501"}'::jsonb, now() - interval '2 days 18 hours'),
  ('88888888-8888-4888-8888-888888888809', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'RESUME_UPLOADED', 'resume', '11111111-1111-4111-8111-111111111101', '{"fileName":"alex-chen-resume.pdf","targetPath":"/s/22222222-2222-4222-8222-222222222201/roster?member=11111111-1111-4111-8111-111111111101"}'::jsonb, now() - interval '2 days'),
  ('88888888-8888-4888-8888-888888888810', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'RESUME_COMMENT_ADDED', 'resume', '11111111-1111-4111-8111-111111111101', '{"anchorSection":"Experience","targetPath":"/s/22222222-2222-4222-8222-222222222201/roster?member=11111111-1111-4111-8111-111111111101"}'::jsonb, now() - interval '36 hours'),
  ('88888888-8888-4888-8888-888888888811', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111103', 'QUESTION_SOLVED', 'interview_question', '55555555-5555-4555-8555-555555555502', '{"title":"Parallel Courses with Cooldown Window","targetPath":"/s/22222222-2222-4222-8222-222222222201/questions?q=55555555-5555-4555-8555-555555555502"}'::jsonb, now() - interval '28 hours'),
  ('88888888-8888-4888-8888-888888888812', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'RESUME_COMMENT_RESOLVED', 'resume', '11111111-1111-4111-8111-111111111101', '{"anchorSection":"Skills","targetPath":"/s/22222222-2222-4222-8222-222222222201/roster?member=11111111-1111-4111-8111-111111111101"}'::jsonb, now() - interval '14 hours'),
  ('88888888-8888-4888-8888-888888888813', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'MOCK_PROPOSED', 'mock_proposal', '44444444-4444-4444-8444-444444444401', '{"title":"Stripe Payment Ledger System Design","targetPath":"/s/22222222-2222-4222-8222-222222222201/mocks?mock=44444444-4444-4444-8444-444444444401"}'::jsonb, now() - interval '10 hours'),
  ('88888888-8888-4888-8888-888888888814', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111103', 'MOCK_LOCKED', 'mock_proposal', '44444444-4444-4444-8444-444444444402', '{"title":"Graphs & Topological Sort Speed Drill","targetPath":"/s/22222222-2222-4222-8222-222222222201/mocks?mock=44444444-4444-4444-8444-444444444402"}'::jsonb, now() - interval '6 hours'),
  ('88888888-8888-4888-8888-888888888815', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111105', 'JOB_OFFER_CELEBRATION', 'job', '33333333-3333-4333-8333-333333333301', '{"company":"Stripe","title":"Software Engineer Intern — Core Payments","status":"Offer","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333301"}'::jsonb, now() - interval '3 hours'),
  ('88888888-8888-4888-8888-888888888816', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111102', 'JOB_OFFER_CELEBRATION', 'job', '33333333-3333-4333-8333-333333333306', '{"company":"Linear","title":"Full-Stack Sync Engine Engineer","status":"Offer","targetPath":"/s/22222222-2222-4222-8222-222222222201/jobs?job=33333333-3333-4333-8333-333333333306"}'::jsonb, now() - interval '1 hour')
ON CONFLICT (id) DO NOTHING;

COMMIT;
