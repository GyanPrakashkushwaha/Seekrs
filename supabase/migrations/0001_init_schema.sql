-- 0001_init_schema.sql
-- Core schema for Seekrs (18 tables, composite FKs, security triggers, indexes, grants)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- Helper Trigger Functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_name text;
  v_avatar_url text;
BEGIN
  v_display_name := left(
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Squad Member'
    ),
    80
  );
  v_avatar_url := left(NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''), 2048);

  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (NEW.id, v_display_name, v_avatar_url)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. public.profiles
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80),
  avatar_url text CHECK (avatar_url IS NULL OR (char_length(avatar_url) <= 2048 AND avatar_url ~* '^https?://' AND avatar_url !~ E'[\\r\\n]')),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000),
  target_roles text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(target_roles) <= 10),
  graduation_window text NOT NULL DEFAULT '' CHECK (char_length(graduation_window) <= 80),
  timezone text NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) <= 64),
  github_url text CHECK (github_url IS NULL OR (char_length(github_url) <= 512 AND github_url ~* '^https?://' AND github_url !~ E'[\\r\\n]')),
  linkedin_url text CHECK (linkedin_url IS NULL OR (char_length(linkedin_url) <= 512 AND linkedin_url ~* '^https?://' AND linkedin_url !~ E'[\\r\\n]')),
  leetcode_url text CHECK (leetcode_url IS NULL OR (char_length(leetcode_url) <= 512 AND leetcode_url ~* '^https?://' AND leetcode_url !~ E'[\\r\\n]')),
  portfolio_url text CHECK (portfolio_url IS NULL OR (char_length(portfolio_url) <= 512 AND portfolio_url ~* '^https?://' AND portfolio_url !~ E'[\\r\\n]')),
  other_url text CHECK (other_url IS NULL OR (char_length(other_url) <= 512 AND other_url ~* '^https?://' AND other_url !~ E'[\\r\\n]')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 2. public.squads
-- ============================================================================

CREATE TABLE public.squads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  target_season text NOT NULL DEFAULT '' CHECK (char_length(target_season) <= 80),
  role_focus text NOT NULL DEFAULT '' CHECK (char_length(role_focus) <= 120),
  invite_code text NOT NULL UNIQUE CHECK (char_length(invite_code) BETWEEN 6 AND 32 AND invite_code ~ '^[A-Z0-9]+$'),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_squads_created_by ON public.squads(created_by);

CREATE TRIGGER trg_squads_updated_at
  BEFORE UPDATE ON public.squads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. public.squad_members
-- ============================================================================

CREATE TABLE public.squad_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  resume_path text CHECK (resume_path IS NULL OR char_length(resume_path) <= 512),
  resume_file_name text CHECK (resume_file_name IS NULL OR char_length(resume_file_name) <= 255),
  resume_size_bytes integer CHECK (resume_size_bytes IS NULL OR (resume_size_bytes > 0 AND resume_size_bytes <= 10485760)),
  resume_updated_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (squad_id, user_id)
);

CREATE INDEX idx_squad_members_user_id ON public.squad_members(user_id);
CREATE INDEX idx_squad_members_squad_id ON public.squad_members(squad_id);

-- ============================================================================
-- 4. public.jobs
-- ============================================================================

CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  url text CHECK (url IS NULL OR (char_length(url) <= 2048 AND url ~* '^https?://' AND url !~ E'[\\r\\n]')),
  normalized_url text CHECK (normalized_url IS NULL OR char_length(normalized_url) <= 2048),
  company text NOT NULL CHECK (char_length(trim(company)) BETWEEN 1 AND 120),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 120),
  work_mode text NOT NULL DEFAULT 'Remote' CHECK (work_mode IN ('Remote', 'Hybrid', 'Onsite')),
  compensation text CHECK (compensation IS NULL OR char_length(compensation) <= 120),
  deadline_at timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000),
  tags text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 15),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, squad_id),
  FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_jobs_squad_created ON public.jobs(squad_id, created_at DESC);
CREATE INDEX idx_jobs_squad_deadline ON public.jobs(squad_id, deadline_at) WHERE deadline_at IS NOT NULL;
CREATE INDEX idx_jobs_squad_norm_url ON public.jobs(squad_id, normalized_url) WHERE normalized_url IS NOT NULL;
CREATE INDEX idx_jobs_squad_company_title ON public.jobs(squad_id, lower(company), lower(title));
CREATE INDEX idx_jobs_tags_gin ON public.jobs USING GIN(tags);

CREATE TRIGGER trg_jobs_updated_at
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. public.job_pins
-- ============================================================================

CREATE TABLE public.job_pins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  job_id uuid NOT NULL,
  pinned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pin_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id),
  FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, pinned_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_job_pins_squad_order ON public.job_pins(squad_id, pin_order ASC, created_at ASC);

-- ============================================================================
-- 6. public.job_upvotes
-- ============================================================================

CREATE TABLE public.job_upvotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  job_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, user_id),
  FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_job_upvotes_squad_job ON public.job_upvotes(squad_id, job_id);

-- ============================================================================
-- 7. public.job_member_statuses
-- ============================================================================

CREATE TABLE public.job_member_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  job_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'Not Applied' CHECK (status IN ('Not Applied', 'Applied', 'OA', 'Interview', 'Offer', 'Rejected')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, user_id),
  FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_job_member_statuses_squad_job ON public.job_member_statuses(squad_id, job_id);
CREATE INDEX idx_job_member_statuses_squad_user ON public.job_member_statuses(squad_id, user_id);

CREATE TRIGGER trg_job_member_statuses_updated_at
  BEFORE UPDATE ON public.job_member_statuses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 8. public.mock_proposals
-- ============================================================================

CREATE TABLE public.mock_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  focus_topic text NOT NULL CHECK (focus_topic IN ('DSA', 'System Design', 'Behavioral', 'Resume Grill', 'Custom')),
  custom_topic text CHECK (custom_topic IS NULL OR char_length(custom_topic) <= 80),
  linked_job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  interviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  interviewee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  observer_ids uuid[] NOT NULL DEFAULT '{}'::uuid[] CHECK (cardinality(observer_ids) <= 10),
  duration_minutes integer NOT NULL CHECK (duration_minutes IN (30, 45, 60)),
  meeting_link text CHECK (meeting_link IS NULL OR (char_length(meeting_link) <= 2048 AND meeting_link ~* '^https?://' AND meeting_link !~ E'[\\r\\n]')),
  status text NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED', 'CHANGES_REQUESTED', 'LOCKED', 'COMPLETED', 'CANCELLED')),
  locked_slot_id uuid,
  locked_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, squad_id),
  CHECK (interviewer_id <> interviewee_id),
  CHECK (NOT (interviewer_id = ANY(observer_ids) OR interviewee_id = ANY(observer_ids))),
  CHECK (
    (status IN ('LOCKED', 'COMPLETED') AND locked_slot_id IS NOT NULL)
    OR (status IN ('PROPOSED', 'CHANGES_REQUESTED', 'CANCELLED') AND locked_slot_id IS NULL)
  ),
  FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, interviewer_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, interviewee_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_mock_proposals_squad_status ON public.mock_proposals(squad_id, status, created_at DESC);

CREATE TRIGGER trg_mock_proposals_updated_at
  BEFORE UPDATE ON public.mock_proposals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 9. public.mock_slots
-- ============================================================================

CREATE TABLE public.mock_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  slot_order integer NOT NULL CHECK (slot_order BETWEEN 1 AND 4),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  UNIQUE (id, proposal_id, squad_id),
  UNIQUE (proposal_id, starts_at),
  FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE
);

CREATE INDEX idx_mock_slots_proposal ON public.mock_slots(proposal_id, slot_order, starts_at);

ALTER TABLE public.mock_proposals
  ADD CONSTRAINT fk_mock_proposals_locked_slot
  FOREIGN KEY (locked_slot_id) REFERENCES public.mock_slots(id) ON DELETE SET NULL;

-- ============================================================================
-- 10. public.mock_slot_availability
-- ============================================================================

CREATE TABLE public.mock_slot_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('AVAILABLE', 'UNAVAILABLE')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slot_id, user_id),
  FOREIGN KEY (slot_id, proposal_id, squad_id) REFERENCES public.mock_slots(id, proposal_id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_mock_slot_avail_proposal ON public.mock_slot_availability(proposal_id, slot_id);

CREATE TRIGGER trg_mock_slot_availability_updated_at
  BEFORE UPDATE ON public.mock_slot_availability
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 11. public.mock_approvals
-- ============================================================================

CREATE TABLE public.mock_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('APPROVE', 'DECLINE')),
  comment text CHECK (comment IS NULL OR char_length(comment) <= 1000),
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, user_id),
  FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_mock_approvals_proposal ON public.mock_approvals(proposal_id);

-- ============================================================================
-- 12. public.mock_rubrics
-- ============================================================================

CREATE TABLE public.mock_rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  problem_solving_score integer NOT NULL CHECK (problem_solving_score BETWEEN 1 AND 5),
  communication_score integer NOT NULL CHECK (communication_score BETWEEN 1 AND 5),
  code_quality_score integer NOT NULL CHECK (code_quality_score BETWEEN 1 AND 5),
  technical_depth_score integer NOT NULL CHECK (technical_depth_score BETWEEN 1 AND 5),
  overall_recommendation text NOT NULL CHECK (overall_recommendation IN ('Strong Hire', 'Hire', 'Lean Hire', 'No Hire')),
  strengths text NOT NULL DEFAULT '' CHECK (char_length(strengths) <= 4000),
  areas_to_improve text NOT NULL DEFAULT '' CHECK (char_length(areas_to_improve) <= 4000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, author_id),
  FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_mock_rubrics_proposal ON public.mock_rubrics(proposal_id);

CREATE TRIGGER trg_mock_rubrics_updated_at
  BEFORE UPDATE ON public.mock_rubrics
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 13. public.interview_questions
-- ============================================================================

CREATE TABLE public.interview_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  prompt_markdown text NOT NULL CHECK (char_length(trim(prompt_markdown)) BETWEEN 1 AND 20000),
  company text NOT NULL CHECK (char_length(trim(company)) BETWEEN 1 AND 120),
  linked_job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  round_type text NOT NULL CHECK (round_type IN ('OA', 'Technical', 'System Design', 'Behavioral')),
  difficulty text NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
  tags text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 15),
  solution_markdown text NOT NULL DEFAULT '' CHECK (char_length(solution_markdown) <= 20000),
  asked_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, squad_id),
  FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_interview_questions_squad_created ON public.interview_questions(squad_id, created_at DESC);
CREATE INDEX idx_interview_questions_squad_filters ON public.interview_questions(squad_id, round_type, difficulty, company);
CREATE INDEX idx_interview_questions_tags_gin ON public.interview_questions USING GIN(tags);

CREATE TRIGGER trg_interview_questions_updated_at
  BEFORE UPDATE ON public.interview_questions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 14. public.question_progress
-- ============================================================================

CREATE TABLE public.question_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'UNSEEN' CHECK (status IN ('UNSEEN', 'SOLVED', 'NEED_REVIEW')),
  is_bookmarked boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (question_id, user_id),
  FOREIGN KEY (question_id, squad_id) REFERENCES public.interview_questions(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_question_progress_squad_question ON public.question_progress(squad_id, question_id);

CREATE TRIGGER trg_question_progress_updated_at
  BEFORE UPDATE ON public.question_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 15. public.question_comments
-- ============================================================================

CREATE TABLE public.question_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  parent_comment_id uuid REFERENCES public.question_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, question_id, squad_id),
  FOREIGN KEY (question_id, squad_id) REFERENCES public.interview_questions(id, squad_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_question_comments_question_created ON public.question_comments(question_id, created_at ASC);

CREATE TRIGGER trg_question_comments_updated_at
  BEFORE UPDATE ON public.question_comments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 16. public.resume_comments
-- ============================================================================

CREATE TABLE public.resume_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  anchor_section text NOT NULL DEFAULT 'General' CHECK (char_length(trim(anchor_section)) BETWEEN 1 AND 60),
  page_number integer CHECK (page_number IS NULL OR page_number BETWEEN 1 AND 20),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (squad_id, target_user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_resume_comments_squad_target ON public.resume_comments(squad_id, target_user_id, created_at ASC);

CREATE TRIGGER trg_resume_comments_updated_at
  BEFORE UPDATE ON public.resume_comments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 17. public.activity_events
-- ============================================================================

CREATE TABLE public.activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'SQUAD_CREATED',
    'MEMBER_JOINED',
    'JOB_POSTED',
    'JOB_PINNED',
    'JOB_STATUS_UPDATED',
    'JOB_OFFER_CELEBRATION',
    'MOCK_PROPOSED',
    'MOCK_APPROVED',
    'MOCK_DECLINED',
    'MOCK_SLOTS_RESET',
    'MOCK_LOCKED',
    'MOCK_RUBRIC_SUBMITTED',
    'QUESTION_POSTED',
    'QUESTION_SOLVED',
    'RESUME_UPLOADED',
    'RESUME_COMMENT_ADDED',
    'RESUME_COMMENT_RESOLVED'
  )),
  entity_type text NOT NULL CHECK (entity_type IN ('squad', 'job', 'mock_proposal', 'interview_question', 'resume')),
  entity_id uuid NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (squad_id, actor_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_activity_events_squad_created ON public.activity_events(squad_id, created_at DESC);
CREATE INDEX idx_activity_events_squad_type_created ON public.activity_events(squad_id, event_type, created_at DESC);

-- ============================================================================
-- 18. public.external_stats_cache
-- ============================================================================

CREATE TABLE public.external_stats_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('github', 'leetcode')),
  username text NOT NULL CHECK (char_length(trim(username)) BETWEEN 1 AND 100),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetch_status text NOT NULL DEFAULT 'ok' CHECK (fetch_status IN ('ok', 'rate_limited', 'not_found', 'private', 'error')),
  error_message text,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '6 hours'),
  UNIQUE (squad_id, user_id, provider),
  FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_external_stats_cache_lookup ON public.external_stats_cache(squad_id, user_id, provider, expires_at);

-- ============================================================================
-- Cross-Squad Integrity & Privilege Escalation Guard Triggers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_linked_job_same_squad()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.linked_job_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.id = NEW.linked_job_id
        AND j.squad_id = NEW.squad_id
    ) THEN
      RAISE EXCEPTION 'CROSS_SQUAD_LINKED_JOB' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_mock_proposals_validate_linked_job
  BEFORE INSERT OR UPDATE OF linked_job_id, squad_id ON public.mock_proposals
  FOR EACH ROW EXECUTE FUNCTION public.validate_linked_job_same_squad();

CREATE TRIGGER trg_interview_questions_validate_linked_job
  BEFORE INSERT OR UPDATE OF linked_job_id, squad_id ON public.interview_questions
  FOR EACH ROW EXECUTE FUNCTION public.validate_linked_job_same_squad();

CREATE OR REPLACE FUNCTION public.validate_question_comment_parent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.parent_comment_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.question_comments qc
      WHERE qc.id = NEW.parent_comment_id
        AND qc.question_id = NEW.question_id
        AND qc.squad_id = NEW.squad_id
    ) THEN
      RAISE EXCEPTION 'CROSS_SQUAD_OR_QUESTION_PARENT_COMMENT' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_question_comments_validate_parent
  BEFORE INSERT OR UPDATE OF parent_comment_id, question_id, squad_id ON public.question_comments
  FOR EACH ROW EXECUTE FUNCTION public.validate_question_comment_parent();

CREATE OR REPLACE FUNCTION public.prevent_squad_member_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.squad_id IS DISTINCT FROM OLD.squad_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'CANNOT_MUTATE_MEMBERSHIP_KEYS' USING ERRCODE = '42501';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT public.is_squad_owner(OLD.squad_id) THEN
      RAISE EXCEPTION 'ROLE_ESCALATION_FORBIDDEN' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_squad_members_prevent_escalation
  BEFORE UPDATE ON public.squad_members
  FOR EACH ROW EXECUTE FUNCTION public.prevent_squad_member_role_escalation();

CREATE OR REPLACE FUNCTION public.validate_locked_slot_same_proposal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.locked_slot_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.mock_slots ms
      WHERE ms.id = NEW.locked_slot_id
        AND ms.proposal_id = NEW.id
        AND ms.squad_id = NEW.squad_id
    ) THEN
      RAISE EXCEPTION 'LOCKED_SLOT_PROPOSAL_MISMATCH' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_mock_proposals_validate_locked_slot
  BEFORE INSERT OR UPDATE OF locked_slot_id, squad_id ON public.mock_proposals
  FOR EACH ROW EXECUTE FUNCTION public.validate_locked_slot_same_proposal();

CREATE OR REPLACE FUNCTION public.guard_mock_proposal_status_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PROPOSED'
       OR NEW.locked_slot_id IS NOT NULL
       OR NEW.locked_at IS NOT NULL
       OR NEW.version <> 1 THEN
      RAISE EXCEPTION 'MOCK_PROPOSAL_MUST_START_PROPOSED' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.squad_id IS DISTINCT FROM OLD.squad_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.locked_slot_id IS DISTINCT FROM OLD.locked_slot_id
     OR NEW.locked_at IS DISTINCT FROM OLD.locked_at
     OR NEW.version IS DISTINCT FROM OLD.version THEN
    RAISE EXCEPTION 'PROTECTED_MOCK_PROPOSAL_FIELDS' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'LOCKED' AND NEW.status = 'COMPLETED')
      OR (OLD.status IN ('PROPOSED', 'CHANGES_REQUESTED') AND NEW.status = 'CANCELLED')
    ) THEN
      RAISE EXCEPTION 'MOCK_STATUS_TRANSITION_VIA_RPC_ONLY' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_mock_proposals_guard_mutation
  BEFORE INSERT OR UPDATE ON public.mock_proposals
  FOR EACH ROW EXECUTE FUNCTION public.guard_mock_proposal_status_mutation();

CREATE OR REPLACE FUNCTION public.guard_resume_comment_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.squad_id IS DISTINCT FROM OLD.squad_id
     OR NEW.target_user_id IS DISTINCT FROM OLD.target_user_id
     OR NEW.author_id IS DISTINCT FROM OLD.author_id THEN
    RAISE EXCEPTION 'CANNOT_MUTATE_RESUME_COMMENT_KEYS' USING ERRCODE = '42501';
  END IF;

  IF auth.uid() IS DISTINCT FROM OLD.author_id THEN
    IF NEW.body IS DISTINCT FROM OLD.body
       OR NEW.anchor_section IS DISTINCT FROM OLD.anchor_section
       OR NEW.page_number IS DISTINCT FROM OLD.page_number THEN
      RAISE EXCEPTION 'ONLY_AUTHOR_CAN_EDIT_RESUME_COMMENT_BODY' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_resume_comments_guard_update
  BEFORE UPDATE ON public.resume_comments
  FOR EACH ROW EXECUTE FUNCTION public.guard_resume_comment_update();

-- ============================================================================
-- Table & Schema Grants (RLS enforces actual row-level isolation)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
