# Seekrs — Database, RLS, RPC, Storage, Security & Backend Contracts (`analysis.md`)

> **Author**: `teamwork_explorer_survey_2` (Database, Security & Backend Contracts Explorer)
> **Status**: Read-only Survey & Contract Specification (pre-implementation)
> **Source Requirements**: `/home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md` (R1–R6, Acceptance Criteria, Follow-up 2026-12-27T04:28:27Z)

---

## Executive Summary

This document defines the complete backend, database, Row-Level Security (RLS), atomic PostgreSQL RPC, Supabase Storage, SSRF/PDF/Calendar/Stats API, Zod validation, and idempotent seed contracts required before parallel implementation of Seekrs. All 18 application tables enforce strict `squad_id` isolation using `public.is_squad_member(uuid)` (`SECURITY DEFINER`, `STABLE`, `search_path = public`), composite foreign keys `(parent_id, squad_id)` to prevent cross-squad IDOR references at the database engine level, and `SELECT ... FOR UPDATE` inside atomic RPCs for invite-code squad creation/joining and deterministic mock interview auto-locking/resetting.

---

## 1. PostgreSQL Schema Specification (All 18 Required Tables)

### 1.1 Cross-Cutting Schema Conventions
- **Migration order**:
  1. `supabase/migrations/0001_init_schema.sql` — Extensions, helper triggers (`set_updated_at`, `handle_new_user`), all 18 tables, composite FKs, cross-squad link validation triggers, indexes, and grants.
  2. `supabase/migrations/0002_rls_and_storage.sql` — `is_squad_member`, `is_squad_owner`, `try_parse_uuid`, `ENABLE ROW LEVEL SECURITY` + SELECT/INSERT/UPDATE/DELETE policies on all 18 tables, `resumes` bucket creation + `storage.objects` policies.
  3. `supabase/migrations/0003_rpcs.sql` — All 6 atomic PostgreSQL RPCs (plus optional `toggle_mock_slot_availability` convenience RPC) and `REVOKE/GRANT EXECUTE` permissions.
  4. `supabase/migrations/0004_realtime.sql` — Add tables to `supabase_realtime` publication (guarded with `DO $$ IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') ... END $$` so Docker Postgres without Supabase Realtime publication executes cleanly!).
- **Cross-Squad Foreign Key Integrity**:
  - Parent tables (`jobs`, `mock_proposals`, `mock_slots`, `interview_questions`, `question_comments`, `squad_members`) carry composite `UNIQUE` keys including `squad_id`.
  - Child tables carry `squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` and composite `FOREIGN KEY (child_ref_id, squad_id) REFERENCES parent(id, squad_id) ON DELETE CASCADE` so a member of Squad A can never link a child record to a parent record in Squad B.
  - Nullable cross-entity links (`mock_proposals.linked_job_id`, `interview_questions.linked_job_id`) use `ON DELETE SET NULL` plus a `BEFORE INSERT OR UPDATE` trigger (`validate_linked_job_same_squad()`) verifying `jobs.squad_id = NEW.squad_id` whenever `linked_job_id IS NOT NULL`.
- **Auth-to-Profile Sync Trigger (`public.handle_new_user()`)**:
  - Triggered `AFTER INSERT ON auth.users` (`SECURITY DEFINER SET search_path = public`).
  - Inserts `(id, display_name, avatar_url)` into `public.profiles` using `COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(COALESCE(NEW.email, ''), '@', 1), 'Squad Member')` and `NEW.raw_user_meta_data->>'avatar_url'`, with `ON CONFLICT (id) DO NOTHING`.
  - Ensures PostgREST embedded joins (`select('*, author:profiles!created_by(...)')`) always resolve cleanly and Docker RLS tests inserting into `auth.users` automatically get `profiles` rows.

---

### 1.2 Table-by-Table Contract (18 Tables)

#### 1. `public.profiles`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE` | 1:1 with `auth.users` |
| `display_name` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80)` | Populated from OAuth metadata or user |
| `avatar_url` | `text` | `CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048)` | Optional avatar URL |
| `bio` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(bio) <= 1000)` | Member bio |
| `target_roles` | `text[]` | `NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(target_roles) <= 10)` | e.g. `{'SWE Intern', 'Backend'}` |
| `graduation_window` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(graduation_window) <= 80)` | e.g. `May 2026` |
| `timezone` | `text` | `NOT NULL DEFAULT 'UTC' CHECK (char_length(timezone) <= 64)` | IANA TZ (e.g. `America/Los_Angeles`) |
| `github_url` | `text` | `CHECK (github_url IS NULL OR char_length(github_url) <= 512)` | Validated HTTPS URL |
| `linkedin_url` | `text` | `CHECK (linkedin_url IS NULL OR char_length(linkedin_url) <= 512)` | Validated HTTPS URL |
| `leetcode_url` | `text` | `CHECK (leetcode_url IS NULL OR char_length(leetcode_url) <= 512)` | Validated HTTPS URL |
| `portfolio_url` | `text` | `CHECK (portfolio_url IS NULL OR char_length(portfolio_url) <= 512)` | Validated HTTPS URL |
| `other_url` | `text` | `CHECK (other_url IS NULL OR char_length(other_url) <= 512)` | X / Other URL |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auto-updated by `set_updated_at` trigger |

#### 2. `public.squads`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `name` | `text` | `NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80)` | Squad display name |
| `target_season` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(target_season) <= 80)` | e.g. `Summer 2026 Internships` |
| `role_focus` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(role_focus) <= 120)` | e.g. `SWE / ML / Systems` |
| `invite_code` | `text` | `NOT NULL UNIQUE CHECK (char_length(invite_code) BETWEEN 6 AND 32 AND invite_code ~ '^[A-Z0-9]+$')` | Uppercase alphanumeric |
| `created_by` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT` | Creator user ID |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Trigger-maintained |
- **Indexes**: `UNIQUE(invite_code)`, `idx_squads_created_by ON squads(created_by)`.

#### 3. `public.squad_members`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `role` | `text` | `NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member'))` | Protected from self-escalation via trigger |
| `resume_path` | `text` | `CHECK (resume_path IS NULL OR char_length(resume_path) <= 512)` | `{squad_id}/{user_id}/{file}.pdf` in `resumes` bucket |
| `resume_file_name` | `text` | `CHECK (resume_file_name IS NULL OR char_length(resume_file_name) <= 255)` | Original sanitized `.pdf` filename |
| `resume_size_bytes` | `integer` | `CHECK (resume_size_bytes IS NULL OR (resume_size_bytes > 0 AND resume_size_bytes <= 10485760))` | <= 10MB |
| `resume_updated_at` | `timestamptz` | | Timestamp of last upload/replacement |
| `joined_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & Indexes**: `UNIQUE (squad_id, user_id)`, `idx_squad_members_user_id ON squad_members(user_id)`, `idx_squad_members_squad_id ON squad_members(squad_id)`.
- **Security Trigger (`prevent_squad_member_role_escalation`)**: `BEFORE UPDATE` checks if `NEW.role IS DISTINCT FROM OLD.role` and current session user is not privileged (`postgres`/`service_role` or `is_squad_owner`), raising `42501` if a regular member attempts to alter `role` or `squad_id`/`user_id`.

#### 4. `public.jobs`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `created_by` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `url` | `text` | `CHECK (url IS NULL OR char_length(url) <= 2048)` | Nullable for manual fallback |
| `normalized_url` | `text` | `CHECK (normalized_url IS NULL OR char_length(normalized_url) <= 2048)` | Canonicalized URL for dup warning |
| `company` | `text` | `NOT NULL CHECK (char_length(trim(company)) BETWEEN 1 AND 120)` | |
| `title` | `text` | `NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160)` | |
| `location` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(location) <= 120)` | |
| `work_mode` | `text` | `NOT NULL DEFAULT 'Remote' CHECK (work_mode IN ('Remote', 'Hybrid', 'Onsite'))` | |
| `compensation` | `text` | `CHECK (compensation IS NULL OR char_length(compensation) <= 120)` | |
| `deadline_at` | `timestamptz` | | Optional application deadline |
| `notes` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000)` | |
| `tags` | `text[]` | `NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 15)` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & Indexes**:
  - `UNIQUE (id, squad_id)` (composite FK target)
  - `FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `idx_jobs_squad_created ON jobs(squad_id, created_at DESC)`
  - `idx_jobs_squad_deadline ON jobs(squad_id, deadline_at) WHERE deadline_at IS NOT NULL`
  - `idx_jobs_squad_norm_url ON jobs(squad_id, normalized_url) WHERE normalized_url IS NOT NULL`
  - `idx_jobs_squad_company_title ON jobs(squad_id, lower(company), lower(title))`
  - `idx_jobs_tags_gin ON jobs USING GIN(tags)`

#### 5. `public.job_pins`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `job_id` | `uuid` | `NOT NULL` | |
| `pinned_by` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `pin_order` | `integer` | `NOT NULL DEFAULT 0` | Lower = higher priority |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (job_id)`, `FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE`, `FOREIGN KEY (squad_id, pinned_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_job_pins_squad_order ON job_pins(squad_id, pin_order ASC, created_at ASC)`.

#### 6. `public.job_upvotes`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `job_id` | `uuid` | `NOT NULL` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (job_id, user_id)`, `FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE`, `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_job_upvotes_squad_job ON job_upvotes(squad_id, job_id)`.

#### 7. `public.job_member_statuses`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `job_id` | `uuid` | `NOT NULL` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `status` | `text` | `NOT NULL DEFAULT 'Not Applied' CHECK (status IN ('Not Applied', 'Applied', 'OA', 'Interview', 'Offer', 'Rejected'))` | Exact R3 enum |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (job_id, user_id)`, `FOREIGN KEY (job_id, squad_id) REFERENCES public.jobs(id, squad_id) ON DELETE CASCADE`, `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_job_member_statuses_squad_job ON job_member_statuses(squad_id, job_id)`, `idx_job_member_statuses_squad_user ON job_member_statuses(squad_id, user_id)`.

#### 8. `public.mock_proposals`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `created_by` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160)` | |
| `focus_topic` | `text` | `NOT NULL CHECK (focus_topic IN ('DSA', 'System Design', 'Behavioral', 'Resume Grill', 'Custom'))` | |
| `custom_topic` | `text` | `CHECK (custom_topic IS NULL OR char_length(custom_topic) <= 80)` | Used if `focus_topic = 'Custom'` |
| `linked_job_id` | `uuid` | `REFERENCES public.jobs(id) ON DELETE SET NULL` | Validated same `squad_id` via trigger |
| `interviewer_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Required participant #1 |
| `interviewee_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Required participant #2 |
| `observer_ids` | `uuid[]` | `NOT NULL DEFAULT '{}'::uuid[] CHECK (cardinality(observer_ids) <= 10)` | Optional observers |
| `duration_minutes` | `integer` | `NOT NULL CHECK (duration_minutes IN (30, 45, 60))` | |
| `meeting_link` | `text` | `CHECK (meeting_link IS NULL OR (char_length(meeting_link) <= 2048 AND meeting_link ~* '^https?://'))` | Optional meeting URL |
| `status` | `text` | `NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED', 'CHANGES_REQUESTED', 'LOCKED', 'COMPLETED', 'CANCELLED'))` | Lifecycle state |
| `locked_slot_id` | `uuid` | `NULL` (FK to `mock_slots(id)` added via `ALTER TABLE` `ON DELETE SET NULL`) | Set iff `LOCKED`/`COMPLETED` |
| `locked_at` | `timestamptz` | | Set when locked |
| `version` | `integer` | `NOT NULL DEFAULT 1` | Monotonic lock/reset counter |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Table Checks & FKs**:
  - `UNIQUE (id, squad_id)`
  - `CHECK (interviewer_id <> interviewee_id)`
  - `CHECK (NOT (interviewer_id = ANY(observer_ids) OR interviewee_id = ANY(observer_ids)))`
  - `CHECK ((status IN ('LOCKED', 'COMPLETED') AND locked_slot_id IS NOT NULL) OR (status IN ('PROPOSED', 'CHANGES_REQUESTED', 'CANCELLED') AND locked_slot_id IS NULL))`
  - `FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, interviewer_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, interviewee_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
- **Indexes**: `idx_mock_proposals_squad_status ON mock_proposals(squad_id, status, created_at DESC)`.

#### 9. `public.mock_slots`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `proposal_id` | `uuid` | `NOT NULL` | |
| `slot_order` | `integer` | `NOT NULL CHECK (slot_order BETWEEN 1 AND 4)` | 2–4 proposed slots |
| `starts_at` | `timestamptz` | `NOT NULL` | Stored in UTC |
| `ends_at` | `timestamptz` | `NOT NULL` | Stored in UTC |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Checks, Uniqueness & FKs**:
  - `CHECK (ends_at > starts_at)`
  - `UNIQUE (id, proposal_id, squad_id)`
  - `UNIQUE (proposal_id, starts_at)`
  - `FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE`
- **Circular FK completion**: `ALTER TABLE public.mock_proposals ADD CONSTRAINT fk_mock_proposals_locked_slot FOREIGN KEY (locked_slot_id) REFERENCES public.mock_slots(id) ON DELETE SET NULL;`
- **Indexes**: `idx_mock_slots_proposal ON mock_slots(proposal_id, slot_order, starts_at)`.

#### 10. `public.mock_slot_availability`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `proposal_id` | `uuid` | `NOT NULL` | |
| `slot_id` | `uuid` | `NOT NULL` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `status` | `text` | `NOT NULL CHECK (status IN ('AVAILABLE', 'UNAVAILABLE'))` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**:
  - `UNIQUE (slot_id, user_id)`
  - `FOREIGN KEY (slot_id, proposal_id, squad_id) REFERENCES public.mock_slots(id, proposal_id, squad_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
- **Indexes**: `idx_mock_slot_avail_proposal ON mock_slot_availability(proposal_id, slot_id)`.

#### 11. `public.mock_approvals`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `proposal_id` | `uuid` | `NOT NULL` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `decision` | `text` | `NOT NULL CHECK (decision IN ('APPROVE', 'DECLINE'))` | |
| `comment` | `text` | `CHECK (comment IS NULL OR char_length(comment) <= 1000)` | Optional comment |
| `decided_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**:
  - `UNIQUE (proposal_id, user_id)`
  - `FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
- **Indexes**: `idx_mock_approvals_proposal ON mock_approvals(proposal_id)`.

#### 12. `public.mock_rubrics`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `proposal_id` | `uuid` | `NOT NULL` | |
| `author_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `problem_solving_score` | `integer` | `NOT NULL CHECK (problem_solving_score BETWEEN 1 AND 5)` | |
| `communication_score` | `integer` | `NOT NULL CHECK (communication_score BETWEEN 1 AND 5)` | |
| `code_quality_score` | `integer` | `NOT NULL CHECK (code_quality_score BETWEEN 1 AND 5)` | |
| `technical_depth_score` | `integer` | `NOT NULL CHECK (technical_depth_score BETWEEN 1 AND 5)` | |
| `overall_recommendation` | `text` | `NOT NULL CHECK (overall_recommendation IN ('Strong Hire', 'Hire', 'Lean Hire', 'No Hire'))` | |
| `strengths` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(strengths) <= 4000)` | |
| `areas_to_improve` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(areas_to_improve) <= 4000)` | |
| `notes` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000)` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**:
  - `UNIQUE (proposal_id, author_id)`
  - `FOREIGN KEY (proposal_id, squad_id) REFERENCES public.mock_proposals(id, squad_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
- **Indexes**: `idx_mock_rubrics_proposal ON mock_rubrics(proposal_id)`.

#### 13. `public.interview_questions`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `created_by` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200)` | |
| `prompt_markdown` | `text` | `NOT NULL CHECK (char_length(trim(prompt_markdown)) BETWEEN 1 AND 20000)` | |
| `company` | `text` | `NOT NULL CHECK (char_length(trim(company)) BETWEEN 1 AND 120)` | |
| `linked_job_id` | `uuid` | `REFERENCES public.jobs(id) ON DELETE SET NULL` | Validated same `squad_id` via trigger |
| `round_type` | `text` | `NOT NULL CHECK (round_type IN ('OA', 'Technical', 'System Design', 'Behavioral'))` | |
| `difficulty` | `text` | `NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard'))` | |
| `tags` | `text[]` | `NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 15)` | |
| `solution_markdown` | `text` | `NOT NULL DEFAULT '' CHECK (char_length(solution_markdown) <= 20000)` | Used in Blur-to-Reveal |
| `asked_at` | `date` | | Optional date encountered |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (id, squad_id)`, `FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_interview_questions_squad_created`, `idx_interview_questions_squad_filters ON interview_questions(squad_id, round_type, difficulty, company)`, `idx_interview_questions_tags_gin USING GIN(tags)`.

#### 14. `public.question_progress`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `question_id` | `uuid` | `NOT NULL` | |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `status` | `text` | `NOT NULL DEFAULT 'UNSEEN' CHECK (status IN ('UNSEEN', 'SOLVED', 'NEED_REVIEW'))` | |
| `is_bookmarked` | `boolean` | `NOT NULL DEFAULT false` | Orthogonal to `status` |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (question_id, user_id)`, `FOREIGN KEY (question_id, squad_id) REFERENCES public.interview_questions(id, squad_id) ON DELETE CASCADE`, `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_question_progress_squad_question ON question_progress(squad_id, question_id)`.

#### 15. `public.question_comments`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `question_id` | `uuid` | `NOT NULL` | |
| `parent_comment_id` | `uuid` | `REFERENCES public.question_comments(id) ON DELETE CASCADE` | Threaded reply (validated same `question_id`/`squad_id` via trigger) |
| `author_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `body` | `text` | `NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 5000)` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **Uniqueness & FKs**: `UNIQUE (id, question_id, squad_id)`, `FOREIGN KEY (question_id, squad_id) REFERENCES public.interview_questions(id, squad_id) ON DELETE CASCADE`, `FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`.
- **Indexes**: `idx_question_comments_question_created ON question_comments(question_id, created_at ASC)`.

#### 16. `public.resume_comments`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `target_user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Resume owner |
| `author_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Reviewer |
| `anchor_section` | `text` | `NOT NULL DEFAULT 'General' CHECK (char_length(trim(anchor_section)) BETWEEN 1 AND 60)` | e.g. `Experience`, `Projects`, `Skills`, `Header`, `Education`, `Formatting`, `General` |
| `page_number` | `integer` | `CHECK (page_number IS NULL OR page_number BETWEEN 1 AND 20)` | Optional page anchor |
| `body` | `text` | `NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000)` | |
| `status` | `text` | `NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED'))` | PR-style resolve/reopen |
| `resolved_by` | `uuid` | `REFERENCES public.profiles(id) ON DELETE SET NULL` | |
| `resolved_at` | `timestamptz` | | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **FKs & Indexes**:
  - `FOREIGN KEY (squad_id, target_user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `FOREIGN KEY (squad_id, author_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `idx_resume_comments_squad_target ON resume_comments(squad_id, target_user_id, created_at ASC)`

#### 17. `public.activity_events`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | |
| `actor_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | |
| `event_type` | `text` | `NOT NULL CHECK (event_type IN ('SQUAD_CREATED','MEMBER_JOINED','JOB_POSTED','JOB_PINNED','JOB_STATUS_UPDATED','JOB_OFFER_CELEBRATION','MOCK_PROPOSED','MOCK_APPROVED','MOCK_DECLINED','MOCK_SLOTS_RESET','MOCK_LOCKED','MOCK_RUBRIC_SUBMITTED','QUESTION_POSTED','QUESTION_SOLVED','RESUME_UPLOADED','RESUME_COMMENT_ADDED','RESUME_COMMENT_RESOLVED'))` | |
| `entity_type` | `text` | `NOT NULL CHECK (entity_type IN ('squad','job','mock_proposal','interview_question','resume'))` | |
| `entity_id` | `uuid` | `NOT NULL` | |
| `metadata` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Structured summary fields |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
- **FKs & Indexes**: `FOREIGN KEY (squad_id, actor_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`, `idx_activity_events_squad_created ON activity_events(squad_id, created_at DESC)`, `idx_activity_events_squad_type_created ON activity_events(squad_id, event_type, created_at DESC)`.

#### 18. `public.external_stats_cache`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `squad_id` | `uuid` | `NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE` | Strict squad isolation |
| `user_id` | `uuid` | `NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Target squad member |
| `provider` | `text` | `NOT NULL CHECK (provider IN ('github', 'leetcode'))` | |
| `username` | `text` | `NOT NULL CHECK (char_length(trim(username)) BETWEEN 1 AND 100)` | Extracted handle |
| `stats` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Normalized telemetry |
| `fetch_status` | `text` | `NOT NULL DEFAULT 'ok' CHECK (fetch_status IN ('ok', 'rate_limited', 'not_found', 'private', 'error'))` | |
| `error_message` | `text` | | Non-sensitive status detail |
| `fetched_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `expires_at` | `timestamptz` | `NOT NULL DEFAULT (now() + interval '6 hours')` | >= 6h TTL for `ok`/`not_found` |
- **Uniqueness, FKs & Indexes**:
  - `UNIQUE (squad_id, user_id, provider)`
  - `FOREIGN KEY (squad_id, user_id) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE`
  - `idx_external_stats_cache_lookup ON external_stats_cache(squad_id, user_id, provider, expires_at)`

---

## 2. Complete RLS Design, Storage Policies & Docker PostgreSQL Test Shims

### 2.1 Core Security Helper Functions
```sql
CREATE OR REPLACE FUNCTION public.is_squad_member(p_squad_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.squad_members sm
    WHERE sm.squad_id = p_squad_id
      AND sm.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_squad_owner(p_squad_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.squad_members sm
    WHERE sm.squad_id = p_squad_id
      AND sm.user_id = auth.uid()
      AND sm.role = 'owner'
  );
$$;

CREATE OR REPLACE FUNCTION public.try_parse_uuid(p_text text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN p_text::uuid
    ELSE NULL
  END;
$$;
```
- `REVOKE ALL ON FUNCTION public.is_squad_member(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.is_squad_member(uuid) TO anon, authenticated;`
- `REVOKE ALL ON FUNCTION public.is_squad_owner(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.is_squad_owner(uuid) TO anon, authenticated;`
- `GRANT EXECUTE ON FUNCTION public.try_parse_uuid(text) TO anon, authenticated;`

### 2.2 Policy Matrix Across All 18 Tables
Every table MUST execute `ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;`. (Do NOT use `FORCE ROW LEVEL SECURITY` so `postgres`-owned `SECURITY DEFINER` RPCs bypass RLS while `authenticated` and `anon` roles always enforce RLS.)

| # | Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|---|
| 1 | `squads` | `is_squad_member(id)` | `auth.uid() IS NOT NULL AND created_by = auth.uid()` | `is_squad_owner(id)` | `is_squad_owner(id)` |
| 2 | `squad_members` | `is_squad_member(squad_id)` | `false` *(exclusively via `create_squad_with_owner` / `join_squad_by_invite_code` RPCs)* | `is_squad_member(squad_id) AND user_id = auth.uid()` *(role locked by trigger)* | `is_squad_member(squad_id) AND (user_id = auth.uid() OR is_squad_owner(squad_id))` |
| 3 | `jobs` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND created_by = auth.uid()` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND (created_by = auth.uid() OR is_squad_owner(squad_id))` |
| 4 | `job_pins` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND pinned_by = auth.uid()` | `is_squad_member(squad_id)` | `is_squad_member(squad_id)` |
| 5 | `job_upvotes` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND user_id = auth.uid()` | `false` *(toggle via insert/delete)* | `is_squad_member(squad_id) AND user_id = auth.uid()` |
| 6 | `job_member_statuses` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND user_id = auth.uid()` | `is_squad_member(squad_id) AND user_id = auth.uid()` | `is_squad_member(squad_id) AND user_id = auth.uid()` |
| 7 | `mock_proposals` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND created_by = auth.uid()` | `is_squad_member(squad_id) AND auth.uid() IN (created_by, interviewer_id, interviewee_id)` *(status/lock fields protected by trigger/RPC)* | `is_squad_member(squad_id) AND (created_by = auth.uid() OR is_squad_owner(squad_id))` |
| 8 | `mock_slots` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND EXISTS (SELECT 1 FROM mock_proposals mp WHERE mp.id = proposal_id AND mp.squad_id = mock_slots.squad_id AND mp.status IN ('PROPOSED','CHANGES_REQUESTED') AND auth.uid() IN (mp.created_by, mp.interviewer_id, mp.interviewee_id))` | `false` *(slot edits go through `update_mock_slots_and_reset` RPC)* | `false` *(slot edits go through `update_mock_slots_and_reset` RPC)* |
| 9 | `mock_slot_availability` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND user_id = auth.uid() AND EXISTS (SELECT 1 FROM mock_proposals mp WHERE mp.id = proposal_id AND mp.status IN ('PROPOSED','CHANGES_REQUESTED'))` | `is_squad_member(squad_id) AND user_id = auth.uid() AND EXISTS (SELECT 1 FROM mock_proposals mp WHERE mp.id = proposal_id AND mp.status IN ('PROPOSED','CHANGES_REQUESTED'))` | `is_squad_member(squad_id) AND user_id = auth.uid() AND EXISTS (SELECT 1 FROM mock_proposals mp WHERE mp.id = proposal_id AND mp.status IN ('PROPOSED','CHANGES_REQUESTED'))` |
| 10 | `mock_approvals` | `is_squad_member(squad_id)` | `false` *(exclusively via `cast_mock_decision` RPC)* | `false` *(exclusively via `cast_mock_decision` RPC)* | `false` *(exclusively via `update_mock_slots_and_reset` / `cast_mock_decision`)* |
| 11 | `mock_rubrics` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND author_id = auth.uid() AND EXISTS (SELECT 1 FROM mock_proposals mp WHERE mp.id = proposal_id AND mp.status IN ('LOCKED','COMPLETED'))` | `is_squad_member(squad_id) AND author_id = auth.uid()` | `is_squad_member(squad_id) AND author_id = auth.uid()` |
| 12 | `interview_questions` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND created_by = auth.uid()` | `is_squad_member(squad_id) AND (created_by = auth.uid() OR is_squad_owner(squad_id))` | `is_squad_member(squad_id) AND (created_by = auth.uid() OR is_squad_owner(squad_id))` |
| 13 | `question_progress` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND user_id = auth.uid()` | `is_squad_member(squad_id) AND user_id = auth.uid()` | `is_squad_member(squad_id) AND user_id = auth.uid()` |
| 14 | `question_comments` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND author_id = auth.uid()` | `is_squad_member(squad_id) AND author_id = auth.uid()` | `is_squad_member(squad_id) AND (author_id = auth.uid() OR is_squad_owner(squad_id))` |
| 15 | `profiles` | `auth.uid() = id OR EXISTS (SELECT 1 FROM squad_members m1 JOIN squad_members m2 ON m1.squad_id = m2.squad_id WHERE m1.user_id = auth.uid() AND m2.user_id = profiles.id)` | `auth.uid() = id` | `auth.uid() = id` | `auth.uid() = id` |
| 16 | `resume_comments` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND author_id = auth.uid()` | `is_squad_member(squad_id) AND (author_id = auth.uid() OR target_user_id = auth.uid())` *(trigger prevents non-author from editing `body`/`anchor_section`)* | `is_squad_member(squad_id) AND (author_id = auth.uid() OR is_squad_owner(squad_id))` |
| 17 | `activity_events` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND actor_id = auth.uid()` | `false` *(immutable audit log)* | `false` *(immutable audit log)* |
| 18 | `external_stats_cache` | `is_squad_member(squad_id)` | `is_squad_member(squad_id)` | `is_squad_member(squad_id)` | `is_squad_member(squad_id) AND (user_id = auth.uid() OR is_squad_owner(squad_id))` |

> **Critical Guardrail on `mock_proposals` Direct Updates**: Add a `BEFORE UPDATE` trigger `guard_mock_proposal_status_mutation()` on `mock_proposals` so direct client `UPDATE` cannot forge `status = 'LOCKED'`, `locked_slot_id`, `locked_at`, or `version` (only `SECURITY DEFINER` RPCs running as `postgres` can set `LOCKED`/`locked_slot_id`).

### 2.3 Private `resumes` Bucket & `storage.objects` Policies
- Bucket configuration:
  ```sql
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('resumes', 'resumes', false, 10485760, ARRAY['application/pdf'])
  ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf'];
  ```
- Required object key format: `{squad_id}/{user_id}/{filename}.pdf` (exactly 2 parent folder segments).
- Policies on `storage.objects`:
  - **SELECT**: `bucket_id = 'resumes' AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))`
  - **INSERT**: `bucket_id = 'resumes' AND array_length(storage.foldername(name), 1) = 2 AND lower(name) LIKE '%.pdf' AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1])) AND (storage.foldername(name))[2] = auth.uid()::text`
  - **UPDATE**: Same as INSERT (both `USING` and `WITH CHECK`).
  - **DELETE**: `bucket_id = 'resumes' AND array_length(storage.foldername(name), 1) = 2 AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1])) AND (storage.foldername(name))[2] = auth.uid()::text`

### 2.4 Docker PostgreSQL RLS Test Shim Requirements (`tests/rls/00_supabase_shim.sql`)
Run inside `postgres:16-alpine` (ephemeral Docker container for `npm run test:rls`) **before** applying `supabase/migrations/*.sql`:
1. **Roles**:
   - `CREATE ROLE anon NOLOGIN NOINHERIT;`
   - `CREATE ROLE authenticated NOLOGIN NOINHERIT;`
   - `CREATE ROLE service_role NOLOGIN BYPASSRLS;`
2. **Schema `auth`**:
   - `auth.users`: `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `instance_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'`, `aud text DEFAULT 'authenticated'`, `role text DEFAULT 'authenticated'`, `email text UNIQUE`, `encrypted_password text DEFAULT ''`, `email_confirmed_at timestamptz DEFAULT now()`, `raw_app_meta_data jsonb DEFAULT '{"provider":"email","providers":["email"]}'::jsonb`, `raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`.
   - `auth.uid()`: Reads `request.jwt.claim.sub` or `request.jwt.claims::jsonb->>'sub'` via `current_setting(..., true)`.
   - `auth.role()`: Reads `request.jwt.claim.role` or `current_user`.
3. **Schema `storage`**:
   - `storage.buckets` (`id text PRIMARY KEY`, `name text NOT NULL`, `public boolean NOT NULL DEFAULT false`, `file_size_limit bigint`, `allowed_mime_types text[]`, `created_at timestamptz DEFAULT now()`).
   - `storage.objects` (`id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `bucket_id text REFERENCES storage.buckets(id)`, `name text NOT NULL`, `owner uuid`, `metadata jsonb DEFAULT '{}'::jsonb`, `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`, `UNIQUE (bucket_id, name)`), with `ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;`.
   - `storage.foldername(name text) RETURNS text[]` (`IMMUTABLE`): slices `string_to_array(name, '/')` excluding the filename element.
4. **Grants**:
   - `GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated;`
   - `GRANT SELECT ON storage.buckets TO authenticated;`
   - `GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;`
   - Note: Real migrations MUST grant `SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;` (and `SELECT` on `storage.objects` etc.) so RLS is actually tested instead of failing early on table-level privileges.
5. **Test Execution Rule**: Tests execute `SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '<user-uuid>', true);` inside rolled-back or isolated transactions so `BYPASSRLS` on `postgres` is never active during assertions.

---

## 3. Atomic PostgreSQL RPC Contracts

All RPCs are `SECURITY DEFINER`, `SET search_path = public`, validate `auth.uid() IS NOT NULL`, and emit `activity_events`.

### 3.1 `public.create_squad_with_owner(p_name text, p_target_season text DEFAULT '', p_role_focus text DEFAULT '')`
- **Returns**: `public.squads`
- **Grants**: `authenticated` only.
- **Logic**:
  1. Require `auth.uid() IS NOT NULL` (else SQLSTATE `42501`).
  2. Validate `char_length(trim(p_name)) BETWEEN 2 AND 80`.
  3. Upsert minimal `profiles` row (`ON CONFLICT (id) DO NOTHING`).
  4. Generate 8-char uppercase alphanumeric `invite_code` from safe alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` using `gen_random_bytes(8)` (retry up to 5 times on unique conflict).
  5. Insert into `squads`, insert `'owner'` row into `squad_members`, insert `'SQUAD_CREATED'` into `activity_events`, return `squads` row.

### 3.2 `public.get_invite_preview(p_invite_code text)`
- **Returns**: `TABLE (squad_id uuid, name text, target_season text, role_focus text, member_count bigint)`
- **Security**: `STABLE SECURITY DEFINER SET search_path = public`
- **Grants**: `anon, authenticated` (safe for `/join/[code]` unauthenticated landing page).
- **Logic**: Normalizes `upper(trim(p_invite_code))`, returns ONLY non-sensitive metadata (`squad_id`, `name`, `target_season`, `role_focus`, `member_count`). NEVER exposes `invite_code`, member list, emails, jobs, or notes. Returns 0 rows if invalid.

### 3.3 `public.join_squad_by_invite_code(p_invite_code text)`
- **Returns**: `public.squads`
- **Grants**: `authenticated` only.
- **Logic**:
  1. Require `auth.uid() IS NOT NULL`.
  2. `SELECT * INTO v_squad FROM public.squads WHERE invite_code = upper(trim(p_invite_code)) FOR SHARE;` (if not found, `RAISE EXCEPTION 'INVALID_INVITE_CODE' USING ERRCODE = 'P0002'`).
  3. Ensure `profiles` row exists (`ON CONFLICT (id) DO NOTHING`).
  4. Check existing `squad_members (squad_id, user_id)`: if present, return `v_squad` idempotently without duplicate event.
  5. Insert `(v_squad.id, auth.uid(), 'member')` into `squad_members` and log `'MEMBER_JOINED'` into `activity_events`. Return `v_squad`.

### 3.4 `public.evaluate_and_lock_mock_proposal(p_proposal_id uuid)`
- **Returns**: `public.mock_proposals`
- **Grants**: `authenticated` only.
- **Locking & Determinism**:
  1. Require `auth.uid() IS NOT NULL`.
  2. `SELECT * INTO v_proposal FROM public.mock_proposals WHERE id = p_proposal_id FOR UPDATE;` (raise `P0002` if missing).
  3. Verify `public.is_squad_member(v_proposal.squad_id)` (else `42501`).
  4. If `v_proposal.status IN ('LOCKED', 'COMPLETED', 'CANCELLED')`, return `v_proposal` immediately.
  5. Verify required participants (`v_proposal.interviewer_id` and `v_proposal.interviewee_id`):
     - If either has `mock_approvals.decision = 'DECLINE'`, ensure `status = 'CHANGES_REQUESTED'` and return `v_proposal`.
     - If count of `'APPROVE'` among `{interviewer_id, interviewee_id}` `< 2`, return `v_proposal`.
  6. Find winning slot with **100% overlap among required participants**:
     ```sql
     SELECT ms.* INTO v_winning_slot
     FROM public.mock_slots ms
     WHERE ms.proposal_id = v_proposal.id
       AND EXISTS (
         SELECT 1 FROM public.mock_slot_availability a1
         WHERE a1.slot_id = ms.id AND a1.user_id = v_proposal.interviewer_id AND a1.status = 'AVAILABLE'
       )
       AND EXISTS (
         SELECT 1 FROM public.mock_slot_availability a2
         WHERE a2.slot_id = ms.id AND a2.user_id = v_proposal.interviewee_id AND a2.status = 'AVAILABLE'
       )
     ORDER BY ms.starts_at ASC, ms.slot_order ASC, ms.id ASC
     LIMIT 1;
     ```
  7. **Deterministic Tie-Breaking**: Earliest UTC `starts_at ASC`, then `slot_order ASC`, then `id ASC`.
  8. If `v_winning_slot` found: update `mock_proposals` (`status = 'LOCKED'`, `locked_slot_id = v_winning_slot.id`, `locked_at = now()`, `version = version + 1`), log `'MOCK_LOCKED'` in `activity_events` with `{ title, locked_slot_id, starts_at, ends_at }`, and return updated row. Else keep `'PROPOSED'`.

### 3.5 `public.cast_mock_decision(p_proposal_id uuid, p_decision text, p_comment text DEFAULT NULL)`
- **Returns**: `public.mock_proposals`
- **Grants**: `authenticated` only.
- **Logic**:
  1. Require `auth.uid() IS NOT NULL` and `p_decision IN ('APPROVE', 'DECLINE')`.
  2. `SELECT * INTO v_proposal FROM public.mock_proposals WHERE id = p_proposal_id FOR UPDATE;`.
  3. Verify `auth.uid() IN (v_proposal.interviewer_id, v_proposal.interviewee_id)` (else `42501`).
  4. Verify `v_proposal.status IN ('PROPOSED', 'CHANGES_REQUESTED')` (else raise `P0001` `'PROPOSAL_ALREADY_FINALIZED'`).
  5. Upsert `mock_approvals (squad_id, proposal_id, user_id, decision, comment, decided_at)` on `(proposal_id, user_id)`.
  6. If `p_decision = 'DECLINE'`:
     - **Reset prior approvals cleanly**: `DELETE FROM public.mock_approvals WHERE proposal_id = p_proposal_id AND user_id <> auth.uid();` (retains decliner's `'DECLINE'` + comment while invalidating other party's stale approval).
     - Set `status = 'CHANGES_REQUESTED'`, `updated_at = now()`.
     - Log `'MOCK_DECLINED'` in `activity_events` with `{ title, comment }`.
     - Return updated `mock_proposals`.
  7. If `p_decision = 'APPROVE'`:
     - If `v_proposal.status = 'CHANGES_REQUESTED'` and no `'DECLINE'` rows remain for `p_proposal_id`, set `status = 'PROPOSED'`.
     - Log `'MOCK_APPROVED'` in `activity_events`.
     - Return `public.evaluate_and_lock_mock_proposal(p_proposal_id)`.

### 3.6 `public.update_mock_slots_and_reset(p_proposal_id uuid, p_slots jsonb)`
- **Returns**: `public.mock_proposals`
- **Grants**: `authenticated` only.
- **Logic**:
  1. Require `auth.uid() IS NOT NULL`.
  2. `SELECT * INTO v_proposal FROM public.mock_proposals WHERE id = p_proposal_id FOR UPDATE;`.
  3. Verify `public.is_squad_member(v_proposal.squad_id)` AND `auth.uid() IN (v_proposal.created_by, v_proposal.interviewer_id, v_proposal.interviewee_id)`.
  4. Verify `v_proposal.status IN ('PROPOSED', 'CHANGES_REQUESTED')`.
  5. Validate `jsonb_typeof(p_slots) = 'array'` and `jsonb_array_length(p_slots) BETWEEN 2 AND 4`; every element has valid `starts_at < ends_at`.
  6. Clean reset:
     - `DELETE FROM public.mock_approvals WHERE proposal_id = p_proposal_id;`
     - `DELETE FROM public.mock_slot_availability WHERE proposal_id = p_proposal_id;`
     - `DELETE FROM public.mock_slots WHERE proposal_id = p_proposal_id;`
     - Insert 2–4 new `mock_slots` (`slot_order` `1..N`).
     - Update `mock_proposals SET status = 'PROPOSED', locked_slot_id = NULL, locked_at = NULL, version = version + 1, updated_at = now()`.
  7. Log `'MOCK_SLOTS_RESET'` in `activity_events`. Return updated `mock_proposals`.

### 3.7 Optional Helper RPC: `public.toggle_mock_slot_availability(p_slot_id uuid, p_status text)`
- Locks `mock_proposals` `FOR UPDATE`, verifies caller is a participant (`interviewer_id`, `interviewee_id`, or in `observer_ids`) and `status IN ('PROPOSED', 'CHANGES_REQUESTED')`, upserts `mock_slot_availability`, and if caller is required participant calls `evaluate_and_lock_mock_proposal(proposal_id)` so locking works regardless of whether availability or approval happens second!

---

## 4. Security, Validation & External Integration Contracts

### 4.1 SSRF-Protected Smart URL Auto-Parser (`POST /api/jobs/parse-url`)
- **Auth**: Must verify authenticated Supabase session (`401` if unauthenticated) + validate request body with `parseJobUrlRequestSchema`.
- **Blocked IP Ranges (IPv4 & IPv6 bitwise/CIDR checks via `node:net`, zero regex shortcuts)**:
  - IPv4:
    - `0.0.0.0/8` (Unspecified / "this network")
    - `10.0.0.0/8` (RFC 1918 private)
    - `100.64.0.0/10` (CGNAT / RFC 6598)
    - `127.0.0.0/8` (Loopback)
    - `169.254.0.0/16` (Link-local & Cloud Metadata `169.254.169.254`)
    - `172.16.0.0/12` (RFC 1918 private)
    - `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24` (IETF reserved/benchmark/doc)
    - `192.168.0.0/16` (RFC 1918 private)
    - `224.0.0.0/4` (Multicast) & `240.0.0.0/4` (Reserved / broadcast `255.255.255.255`)
  - IPv6:
    - `::/128` (Unspecified)
    - `::1/128` (Loopback)
    - `::ffff:0:0/96` (IPv4-mapped IPv6 — extract lower 32 bits or dotted suffix and apply ALL IPv4 rules!)
    - `::/96` (IPv4-compatible deprecated)
    - `64:ff9b::/96` & `64:ff9b:1::/48` (NAT64)
    - `100::/64` (Discard-only)
    - `2001:db8::/32` (Documentation)
    - `fc00::/7` (Unique Local Address — `fc00::` and `fd00::`)
    - `fe80::/10` (Link-local)
    - `ff00::/8` (Multicast)
- **Protocol & URL Rules**:
  - Only `http:` or `https:`; reject embedded credentials (`url.username || url.password`); reject non-standard ports (allow only empty/`80`/`443`).
  - Reject IP literal hostnames that fall in blocked ranges immediately before DNS lookup.
- **DNS Lookup & Rebinding Defense**:
  - Resolve `dns.lookup(hostname, { all: true, verbatim: true })` (via injectable resolver for unit tests).
  - If 0 addresses returned or ANY returned address is blocked → throw `SSRF_BLOCKED`.
  - Use custom `undici` dispatcher `connect: { lookup }` (or validated IP hook) so socket connection itself cannot re-bind to a private IP (TOCTOU protection).
- **Redirects, Timeout & Size Cap**:
  - `redirect: 'manual'`, loop max `3` hops (`redirectsFollowed <= 3`; a 4th `3xx` aborts with `TOO_MANY_REDIRECTS`). Re-validate scheme, port, hostname, and DNS on EVERY hop.
  - `AbortController` enforcing **5,000 ms** total deadline across redirects + body read (`TIMEOUT`).
  - Check `Content-Length > 1_048_576` upfront AND stream response body via `ReadableStream` reader counting cumulative bytes, aborting immediately if `> 1_048_576` bytes (`BODY_TOO_LARGE`).
- **Metadata Extraction (`src/lib/jobs/parser.ts`)**:
  1. **JSON-LD `schema.org/JobPosting`**: Parse all `<script type="application/ld+json">` blocks (supporting arrays and `@graph`), extract `title`, `hiringOrganization.name`, `jobLocationType === 'TELECOMMUTE'` → `'Remote'`, `jobLocation.address`, `baseSalary`, `validThrough` → `deadlineAt`, `description` snippet.
  2. **OpenGraph / Meta Fallback**: `og:title`, `og:site_name`, `og:description`, `meta[name="description"]`, `<title>`.
- **Response Envelope & Graceful Manual Fallback**:
  - SSRF/Invalid URL → HTTP `400` `{ ok: false, code: 'INVALID_URL' | 'SSRF_BLOCKED', fallbackRequired: true, message, data: null }`.
  - Redirect limit / Timeout / >1MB / Upstream 4xx-5xx → HTTP `200` `{ ok: false, code: 'TOO_MANY_REDIRECTS' | 'TIMEOUT' | 'BODY_TOO_LARGE' | 'FETCH_FAILED', fallbackRequired: true, message, data: { url, normalizedUrl } }` (or `422` if caller checks status; returning `400` on `SSRF_BLOCKED`/`INVALID_URL` and `200` with `ok: false, fallbackRequired: true` on upstream timeouts/bot-blocks ensures security tests assert 4xx on SSRF while UI gracefully falls back to manual entry!).

### 4.2 Triple PDF Validation & Short-TTL Signed URLs
- **Shared validator (`src/lib/validators/pdf.ts`)** (runs both client-side and server-side):
  1. Extension check: sanitized basename ends with `.pdf` (case-insensitive), no path traversal (`..`, `/`, `\`, null byte).
  2. MIME check: `file.type === 'application/pdf'`.
  3. Size check: `file.size > 0 && file.size <= 10 * 1024 * 1024` (`10_485_760` bytes).
  4. Magic-bytes check: first 5 bytes equal `[0x25, 0x50, 0x44, 0x46, 0x2D]` (`%PDF-`).
- **Server Endpoints**:
  - `POST /api/resumes/upload`: Multipart `FormData` (`squadId`, `file`). Verifies `auth.uid()` and `squad_members` membership, executes all 4 PDF checks on server buffer, uploads to `resumes` bucket at `{squadId}/{userId}/resume-{timestamp}.pdf` using authenticated SSR client, updates `squad_members.resume_*`, deletes prior `resume_path` if replaced, logs `'RESUME_UPLOADED'` in `activity_events`.
  - `GET /api/resumes/signed-url?squadId=...&targetUserId=...`: Verifies `auth.uid()` and `squad_members` membership, reads `resume_path` from `squad_members`, generates signed URL with **120-second TTL** (`createSignedUrl(resumePath, 120)`), sets `Cache-Control: no-store`.

### 4.3 RFC-5545 `.ics` Generation & Google Calendar Deep Link (`src/lib/calendar/ics.ts`)
- **RFC-5545 Rules**:
  - Strict `\r\n` (`CRLF`) line endings; fold lines > 75 UTF-8 octets with `\r\n ` (space).
  - Escape `\` → `\\`, `;` → `\;`, `,` → `\,`, newlines → `\n`.
  - UTC timestamps formatted `YYYYMMDDTHHMMSSZ`.
  - Required fields: `BEGIN:VCALENDAR`, `VERSION:2.0`, `PRODID:-//Seekrs//Mock Interview Scheduler//EN`, `CALSCALE:GREGORIAN`, `METHOD:PUBLISH`, `BEGIN:VEVENT`, `UID:<proposalId>-v<version>@seekrs.app`, `DTSTAMP`, `DTSTART`, `DTEND`, `SUMMARY`, `DESCRIPTION`, `LOCATION`, `STATUS:CONFIRMED`, optional `URL`, `END:VEVENT`, `END:VCALENDAR`.
  - Download route: `GET /api/mocks/[proposalId]/ics` (auth + squad membership + `status IN ('LOCKED', 'COMPLETED')` check; headers `Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="seekrs-mock-<id>.ics"`).
- **Google Calendar Deep Link**:
  - `https://calendar.google.com/calendar/render?action=TEMPLATE&text=...&dates=YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ&details=...&location=...`

### 4.4 `external_stats_cache` 6h+ TTL Caching & Graceful Fallback (`POST /api/stats/refresh` & `src/lib/stats/fetcher.ts`)
- **Handle Extraction**: Extract GitHub handle (`^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$`) and LeetCode handle (`^[a-zA-Z0-9_-]{1,64}$`) strictly from profile URLs (reject arbitrary external hostnames).
- **TTL Policy**:
  - Valid cache hit: `expires_at > now()` (TTL = **6 hours** = `21600s` for `ok` and `not_found`). Return cached row directly (`cached: true`).
  - Stale/missing: fetch GitHub REST (`https://api.github.com/users/{handle}`, 5s timeout) and/or LeetCode GraphQL (`https://leetcode.com/graphql`, 5s timeout).
  - **Fallback**: On `403`/`429` (`rate_limited`) or timeout/5xx (`error`), preserve prior `stats` JSON if an expired row exists, set `fetch_status` accordingly, set short retry `expires_at = now() + 15 minutes`, and return HTTP `200` with `{ stale: true, fetchStatus, stats }`.

### 4.5 Zod Validator Contracts (`src/lib/validators/`)
| File | Required Exports |
|---|---|
| `src/lib/validators/common.ts` | `uuidSchema`, `safeHttpUrlSchema`, `optionalSafeHttpUrlSchema`, `normalizeJobUrl(url)`, `tagsSchema` (max 15 tags, trimmed, 1–32 chars) |
| `src/lib/validators/squad.ts` | `inviteCodeSchema` (6–32 uppercase alphanumeric), `createSquadSchema` (`name`, `targetSeason`, `roleFocus`), `joinSquadSchema` (`inviteCode`) |
| `src/lib/validators/job.ts` | `WORK_MODES`, `JOB_STATUSES`, `workModeSchema`, `jobStatusSchema`, `parseJobUrlRequestSchema`, `createJobSchema`, `updateJobSchema`, `updateJobStatusSchema`, `toggleJobPinSchema` |
| `src/lib/validators/mock.ts` | `MOCK_TOPICS`, `MOCK_DURATIONS`, `MOCK_DECISIONS`, `MOCK_AVAILABILITY`, `MOCK_RECOMMENDATIONS`, `mockSlotInputSchema` (`startsAt < endsAt`), `createMockProposalSchema` (2–4 slots, `interviewerId !== intervieweeId`, observers disjoint), `updateMockSlotsSchema` (2–4 slots), `toggleMockAvailabilitySchema`, `castMockDecisionSchema`, `createMockRubricSchema` (scores `1..5`) |
| `src/lib/validators/question.ts` | `ROUND_TYPES`, `DIFFICULTIES`, `QUESTION_PROGRESS_STATUSES`, `createQuestionSchema`, `updateQuestionSchema`, `upsertQuestionProgressSchema`, `createQuestionCommentSchema` |
| `src/lib/validators/profile.ts` | `updateProfileSchema` (GitHub/LinkedIn/LeetCode/Portfolio/Other URLs, `targetRoles`, `graduationWindow`, `timezone`), `resumeFileMetaSchema`, `createResumeCommentSchema`, `updateResumeCommentSchema`, `refreshStatsSchema` |

---

## 5. Idempotent Seed Contracts (`supabase/seed.sql` & `scripts/seed-dev.ts`)

Per `Follow-up — 2026-12-27T04:28:27Z`, both SQL and TypeScript seeders must populate an identical, rich, realistic squad dataset **idempotently** (safe to re-run without duplicate rows or constraint errors):

1. **Deterministic Seed Entities**:
   - **5 Squad Members**: Fixed UUIDs (`11111111-1111-4111-8111-111111111101`..`05`), `@seed.seekrs.app` emails (avoids colliding with real user accounts), complete `profiles` (bios, target roles, grad windows, GitHub/LinkedIn/LeetCode/Portfolio links), and `external_stats_cache` entries (`expires_at = now() + interval '6 hours'`).
   - **1 Squad** (`22222222-2222-4222-8222-222222222201`, invite code `SEEKRS26`) with 1 `owner` + 4 `member` rows in `squad_members`.
   - **Sample Resume + PR Comments**:
     - `scripts/seed-dev.ts` generates a valid `%PDF-1.4` 1-page sample PDF buffer and uploads it via Supabase Storage API (`upsert: true`) to `resumes/{squad_id}/{owner_id}/alex-chen-resume.pdf` so the `<iframe>` PDF viewer renders immediately.
     - `supabase/seed.sql` sets `squad_members.resume_*` and inserts `storage.objects` row (`ON CONFLICT (bucket_id, name) DO NOTHING`) for local/SQL-editor parity (note: hosted Supabase signed URL download requires the Storage object blob uploaded by `npm run seed:dev` or manual UI upload).
     - 4 `resume_comments` (mix of `OPEN` and `RESOLVED` with `Experience`, `Projects`, `Skills`, `Formatting` anchors and page numbers).
   - **11 Job Opportunities** (`Remote`/`Hybrid`/`Onsite`, tags, compensation, relative deadlines: `<48h` urgent `now() + interval '30 hours'`, `<7d` warning `now() + interval '4 days'`, expired `now() - interval '2 days'`), 3 `job_pins`, upvotes, and varied `job_member_statuses` including `Interview` and `Offer`.
   - **3 Mock Proposals**:
     1. `PROPOSED` with 3 UTC slots (partial overlaps ready for one-click approve → auto-lock).
     2. `LOCKED` with `locked_slot_id` at `now() + interval '1 day'` (live countdown + `.ics` + GCal ready).
     3. `COMPLETED` with `locked_slot_id` at `now() - interval '3 days'` + full `mock_rubrics` scorecard.
   - **7 Interview Questions** across `OA`, `Technical`, `System Design`, `Behavioral` and `Easy`/`Medium`/`Hard`, Markdown + syntax-highlighted code solutions, `question_progress` (`SOLVED`, `NEED_REVIEW`, `is_bookmarked = true`), and threaded `question_comments` (including replies via `parent_comment_id`).
   - **15+ Chronological `activity_events`** across the past 7 days feeding the Squad Pulse Feed & Weekly Squad Momentum Strip.
2. **Idempotency & Auth Safety**:
   - `supabase/seed.sql`: Uses `ON CONFLICT (...) DO NOTHING` on all deterministic IDs/keys and `now() + interval ...` relative timestamps. Compatible with `supabase db reset`, Supabase SQL Editor, and Docker Postgres test DB.
   - `scripts/seed-dev.ts` (`npm run seed:dev`): Uses `SUPABASE_SERVICE_ROLE_KEY` (CLI-only, never imported in `src/`), resolves users by `admin.createUser` / `admin.listUsers` fallback if email already exists, uploads the real `%PDF-1.4` sample PDF, and upserts all 18 tables idempotently.
