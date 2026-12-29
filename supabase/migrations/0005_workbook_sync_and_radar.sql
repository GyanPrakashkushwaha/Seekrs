-- 0005_workbook_sync_and_radar.sql
-- Backward-compatible migration adding Two-Way Multi-Sheet Google Workbook Sync + Company Radar

-- ============================================================================
-- 1. Extend public.jobs with Workbook / Radar / Sync Metadata Columns
-- ============================================================================

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS bucket text NOT NULL DEFAULT '' CHECK (char_length(bucket) <= 80),
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT '' CHECK (char_length(stage) <= 80),
  ADD COLUMN IF NOT EXISTS eligibility text NOT NULL DEFAULT '' CHECK (char_length(eligibility) <= 240),
  ADD COLUMN IF NOT EXISTS fit_score numeric(3,1) CHECK (fit_score IS NULL OR (fit_score >= 0 AND fit_score <= 10)),
  ADD COLUMN IF NOT EXISTS sheet_tag text NOT NULL DEFAULT '' CHECK (char_length(sheet_tag) <= 80),
  ADD COLUMN IF NOT EXISTS posted_deadline_raw text NOT NULL DEFAULT '' CHECK (char_length(posted_deadline_raw) <= 240),
  ADD COLUMN IF NOT EXISTS action_note text NOT NULL DEFAULT '' CHECK (char_length(action_note) <= 2000),
  ADD COLUMN IF NOT EXISTS sheet_status text NOT NULL DEFAULT '' CHECK (char_length(sheet_status) <= 240),
  ADD COLUMN IF NOT EXISTS added_on date,
  ADD COLUMN IF NOT EXISTS external_key text CHECK (external_key IS NULL OR char_length(external_key) <= 320),
  ADD COLUMN IF NOT EXISTS source_tab text CHECK (source_tab IS NULL OR char_length(source_tab) <= 120),
  ADD COLUMN IF NOT EXISTS source_row_number integer CHECK (source_row_number IS NULL OR source_row_number > 0),
  ADD COLUMN IF NOT EXISTS last_synced_hash text CHECK (last_synced_hash IS NULL OR char_length(last_synced_hash) <= 128),
  ADD COLUMN IF NOT EXISTS last_pushed_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_archived_in_sheet boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_squad_external_key
  ON public.jobs(squad_id, external_key)
  WHERE external_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_squad_source_tab
  ON public.jobs(squad_id, source_tab)
  WHERE source_tab IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_squad_fit_score
  ON public.jobs(squad_id, fit_score DESC)
  WHERE fit_score IS NOT NULL;

-- Optional sync metadata on interview_questions for extensible "questions" tab mapping
ALTER TABLE public.interview_questions
  ADD COLUMN IF NOT EXISTS external_key text CHECK (external_key IS NULL OR char_length(external_key) <= 320),
  ADD COLUMN IF NOT EXISTS source_tab text CHECK (source_tab IS NULL OR char_length(source_tab) <= 120),
  ADD COLUMN IF NOT EXISTS last_synced_hash text CHECK (last_synced_hash IS NULL OR char_length(last_synced_hash) <= 128);

CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_squad_external_key
  ON public.interview_questions(squad_id, external_key)
  WHERE external_key IS NOT NULL;

-- ============================================================================
-- 2. public.company_radar (Mirrors the Radar Watchlist Tab)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_radar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_on date,
  bucket text NOT NULL DEFAULT '' CHECK (char_length(bucket) <= 80),
  startup text NOT NULL CHECK (char_length(trim(startup)) BETWEEN 1 AND 120),
  stage text NOT NULL DEFAULT '' CHECK (char_length(stage) <= 80),
  why_watch text NOT NULL DEFAULT '' CHECK (char_length(why_watch) <= 2000),
  careers_url text CHECK (careers_url IS NULL OR (char_length(careers_url) <= 2048 AND careers_url ~* '^https?://' AND careers_url !~ E'[\\r\\n]')),
  normalized_url text CHECK (normalized_url IS NULL OR char_length(normalized_url) <= 2048),
  outreach_status text NOT NULL DEFAULT 'To Reach Out' CHECK (outreach_status IN ('To Reach Out', 'Contacted', 'Replied', 'Referral Secured', 'Archived')),
  owner_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 5000),
  external_key text CHECK (external_key IS NULL OR char_length(external_key) <= 320),
  source_tab text CHECK (source_tab IS NULL OR char_length(source_tab) <= 120),
  source_row_number integer CHECK (source_row_number IS NULL OR source_row_number > 0),
  last_synced_hash text CHECK (last_synced_hash IS NULL OR char_length(last_synced_hash) <= 128),
  last_pushed_at timestamptz,
  is_archived_in_sheet boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, squad_id),
  FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_company_radar_squad_external_key
  ON public.company_radar(squad_id, external_key)
  WHERE external_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_company_radar_squad_status
  ON public.company_radar(squad_id, outreach_status, created_at DESC);

DROP TRIGGER IF EXISTS trg_company_radar_updated_at ON public.company_radar;
CREATE TRIGGER trg_company_radar_updated_at
  BEFORE UPDATE ON public.company_radar
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. public.workbook_connections
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workbook_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL UNIQUE REFERENCES public.squads(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  workbook_id text NOT NULL CHECK (workbook_id ~ '^[A-Za-z0-9_-]{10,128}$'),
  workbook_url text NOT NULL CHECK (char_length(workbook_url) <= 2048 AND workbook_url ~* '^https?://' AND workbook_url !~ E'[\\r\\n]'),
  auth_mode text NOT NULL DEFAULT 'public_readonly' CHECK (auth_mode IN ('public_readonly', 'service_account', 'oauth')),
  encrypted_credentials text,
  sync_interval_minutes integer NOT NULL DEFAULT 15 CHECK (sync_interval_minutes BETWEEN 5 AND 1440),
  status_sync_mode text NOT NULL DEFAULT 'squad_summary' CHECK (status_sync_mode IN ('squad_summary', 'per_member_columns', 'owner_status')),
  conflict_policy text NOT NULL DEFAULT 'sheet_wins' CHECK (conflict_policy IN ('sheet_wins', 'app_wins', 'newest_wins')),
  auto_pin_fit_threshold numeric(3,1) CHECK (auto_pin_fit_threshold IS NULL OR (auto_pin_fit_threshold >= 0 AND auto_pin_fit_threshold <= 10)),
  last_synced_at timestamptz,
  is_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, squad_id),
  FOREIGN KEY (squad_id, created_by) REFERENCES public.squad_members(squad_id, user_id) ON DELETE CASCADE
);

DROP TRIGGER IF EXISTS trg_workbook_connections_updated_at ON public.workbook_connections;
CREATE TRIGGER trg_workbook_connections_updated_at
  BEFORE UPDATE ON public.workbook_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. public.workbook_tab_mappings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workbook_tab_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL,
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  tab_name text NOT NULL CHECK (char_length(trim(tab_name)) BETWEEN 1 AND 120),
  tab_type text NOT NULL DEFAULT 'ignore' CHECK (tab_type IN ('opportunities', 'radar', 'questions', 'ignore')),
  column_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_enabled boolean NOT NULL DEFAULT true,
  last_tab_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, tab_name),
  FOREIGN KEY (connection_id, squad_id) REFERENCES public.workbook_connections(id, squad_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workbook_tab_mappings_squad
  ON public.workbook_tab_mappings(squad_id, tab_type);

DROP TRIGGER IF EXISTS trg_workbook_tab_mappings_updated_at ON public.workbook_tab_mappings;
CREATE TRIGGER trg_workbook_tab_mappings_updated_at
  BEFORE UPDATE ON public.workbook_tab_mappings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. public.sheet_write_outbox
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sheet_write_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('job', 'radar')),
  entity_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('INSERT_ROW', 'UPDATE_ROW')),
  target_tab text NOT NULL CHECK (char_length(trim(target_tab)) BETWEEN 1 AND 120),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'DONE', 'FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sheet_write_outbox_pending
  ON public.sheet_write_outbox(squad_id, status, next_retry_at)
  WHERE status IN ('PENDING', 'FAILED');

DROP TRIGGER IF EXISTS trg_sheet_write_outbox_updated_at ON public.sheet_write_outbox;
CREATE TRIGGER trg_sheet_write_outbox_updated_at
  BEFORE UPDATE ON public.sheet_write_outbox
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. public.workbook_sync_logs
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workbook_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('PULL', 'PUSH', 'TWO_WAY')),
  status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'DRY_RUN')),
  tabs_processed text[] NOT NULL DEFAULT '{}'::text[],
  inserted_count integer NOT NULL DEFAULT 0 CHECK (inserted_count >= 0),
  updated_count integer NOT NULL DEFAULT 0 CHECK (updated_count >= 0),
  pushed_count integer NOT NULL DEFAULT 0 CHECK (pushed_count >= 0),
  archived_count integer NOT NULL DEFAULT 0 CHECK (archived_count >= 0),
  conflict_count integer NOT NULL DEFAULT 0 CHECK (conflict_count >= 0),
  error_summary text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_workbook_sync_logs_squad_started
  ON public.workbook_sync_logs(squad_id, started_at DESC);

-- ============================================================================
-- 7. public.workbook_sync_conflicts
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.workbook_sync_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  squad_id uuid NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('job', 'radar')),
  entity_id uuid NOT NULL,
  tab_name text NOT NULL CHECK (char_length(trim(tab_name)) BETWEEN 1 AND 120),
  sheet_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  app_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_choice text NOT NULL DEFAULT 'PENDING' CHECK (resolved_choice IN ('PENDING', 'SHEET', 'APP')),
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workbook_sync_conflicts_squad_pending
  ON public.workbook_sync_conflicts(squad_id, resolved_choice, created_at DESC);

-- ============================================================================
-- 8. Extend activity_events CHECK constraints
-- ============================================================================

ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_event_type_check;
ALTER TABLE public.activity_events
  ADD CONSTRAINT activity_events_event_type_check CHECK (event_type IN (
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
    'RESUME_COMMENT_RESOLVED',
    'RADAR_ADDED',
    'RADAR_UPDATED',
    'WORKBOOK_SYNCED'
  ));

ALTER TABLE public.activity_events DROP CONSTRAINT IF EXISTS activity_events_entity_type_check;
ALTER TABLE public.activity_events
  ADD CONSTRAINT activity_events_entity_type_check CHECK (entity_type IN (
    'squad',
    'job',
    'mock_proposal',
    'interview_question',
    'resume',
    'company_radar',
    'workbook'
  ));

-- ============================================================================
-- 9. Enable Row Level Security & Strict Squad Isolation Policies
-- ============================================================================

ALTER TABLE public.company_radar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_tab_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sheet_write_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workbook_sync_conflicts ENABLE ROW LEVEL SECURITY;

-- company_radar
DROP POLICY IF EXISTS company_radar_select ON public.company_radar;
CREATE POLICY company_radar_select ON public.company_radar
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS company_radar_insert ON public.company_radar;
CREATE POLICY company_radar_insert ON public.company_radar
  FOR INSERT WITH CHECK (public.is_squad_member(squad_id) AND created_by = auth.uid());

DROP POLICY IF EXISTS company_radar_update ON public.company_radar;
CREATE POLICY company_radar_update ON public.company_radar
  FOR UPDATE
  USING (public.is_squad_member(squad_id))
  WITH CHECK (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS company_radar_delete ON public.company_radar;
CREATE POLICY company_radar_delete ON public.company_radar
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- workbook_connections (owner configures; members can view non-secret metadata)
DROP POLICY IF EXISTS workbook_connections_select ON public.workbook_connections;
CREATE POLICY workbook_connections_select ON public.workbook_connections
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_connections_insert ON public.workbook_connections;
CREATE POLICY workbook_connections_insert ON public.workbook_connections
  FOR INSERT
  WITH CHECK (public.is_squad_owner(squad_id) AND created_by = auth.uid());

DROP POLICY IF EXISTS workbook_connections_update ON public.workbook_connections;
CREATE POLICY workbook_connections_update ON public.workbook_connections
  FOR UPDATE
  USING (public.is_squad_owner(squad_id))
  WITH CHECK (public.is_squad_owner(squad_id));

DROP POLICY IF EXISTS workbook_connections_delete ON public.workbook_connections;
CREATE POLICY workbook_connections_delete ON public.workbook_connections
  FOR DELETE USING (public.is_squad_owner(squad_id));

-- workbook_tab_mappings
DROP POLICY IF EXISTS workbook_tab_mappings_select ON public.workbook_tab_mappings;
CREATE POLICY workbook_tab_mappings_select ON public.workbook_tab_mappings
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_tab_mappings_insert ON public.workbook_tab_mappings;
CREATE POLICY workbook_tab_mappings_insert ON public.workbook_tab_mappings
  FOR INSERT WITH CHECK (public.is_squad_owner(squad_id));

DROP POLICY IF EXISTS workbook_tab_mappings_update ON public.workbook_tab_mappings;
CREATE POLICY workbook_tab_mappings_update ON public.workbook_tab_mappings
  FOR UPDATE
  USING (public.is_squad_owner(squad_id))
  WITH CHECK (public.is_squad_owner(squad_id));

DROP POLICY IF EXISTS workbook_tab_mappings_delete ON public.workbook_tab_mappings;
CREATE POLICY workbook_tab_mappings_delete ON public.workbook_tab_mappings
  FOR DELETE USING (public.is_squad_owner(squad_id));

-- sheet_write_outbox
DROP POLICY IF EXISTS sheet_write_outbox_select ON public.sheet_write_outbox;
CREATE POLICY sheet_write_outbox_select ON public.sheet_write_outbox
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS sheet_write_outbox_insert ON public.sheet_write_outbox;
CREATE POLICY sheet_write_outbox_insert ON public.sheet_write_outbox
  FOR INSERT WITH CHECK (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS sheet_write_outbox_update ON public.sheet_write_outbox;
CREATE POLICY sheet_write_outbox_update ON public.sheet_write_outbox
  FOR UPDATE
  USING (public.is_squad_owner(squad_id))
  WITH CHECK (public.is_squad_owner(squad_id));

DROP POLICY IF EXISTS sheet_write_outbox_delete ON public.sheet_write_outbox;
CREATE POLICY sheet_write_outbox_delete ON public.sheet_write_outbox
  FOR DELETE USING (public.is_squad_owner(squad_id));

-- workbook_sync_logs
DROP POLICY IF EXISTS workbook_sync_logs_select ON public.workbook_sync_logs;
CREATE POLICY workbook_sync_logs_select ON public.workbook_sync_logs
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_sync_logs_insert ON public.workbook_sync_logs;
CREATE POLICY workbook_sync_logs_insert ON public.workbook_sync_logs
  FOR INSERT WITH CHECK (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_sync_logs_update ON public.workbook_sync_logs;
CREATE POLICY workbook_sync_logs_update ON public.workbook_sync_logs
  FOR UPDATE
  USING (public.is_squad_owner(squad_id))
  WITH CHECK (public.is_squad_owner(squad_id));

DROP POLICY IF EXISTS workbook_sync_logs_delete ON public.workbook_sync_logs;
CREATE POLICY workbook_sync_logs_delete ON public.workbook_sync_logs
  FOR DELETE USING (false);

-- workbook_sync_conflicts
DROP POLICY IF EXISTS workbook_sync_conflicts_select ON public.workbook_sync_conflicts;
CREATE POLICY workbook_sync_conflicts_select ON public.workbook_sync_conflicts
  FOR SELECT USING (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_sync_conflicts_insert ON public.workbook_sync_conflicts;
CREATE POLICY workbook_sync_conflicts_insert ON public.workbook_sync_conflicts
  FOR INSERT WITH CHECK (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_sync_conflicts_update ON public.workbook_sync_conflicts;
CREATE POLICY workbook_sync_conflicts_update ON public.workbook_sync_conflicts
  FOR UPDATE
  USING (public.is_squad_member(squad_id))
  WITH CHECK (public.is_squad_member(squad_id));

DROP POLICY IF EXISTS workbook_sync_conflicts_delete ON public.workbook_sync_conflicts;
CREATE POLICY workbook_sync_conflicts_delete ON public.workbook_sync_conflicts
  FOR DELETE USING (public.is_squad_owner(squad_id));

-- ============================================================================
-- 10. Strict Grants (Column-level isolation for encrypted_credentials)
-- ============================================================================

REVOKE ALL ON public.company_radar FROM PUBLIC, anon;
REVOKE ALL ON public.workbook_connections FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.workbook_tab_mappings FROM PUBLIC, anon;
REVOKE ALL ON public.sheet_write_outbox FROM PUBLIC, anon;
REVOKE ALL ON public.workbook_sync_logs FROM PUBLIC, anon;
REVOKE ALL ON public.workbook_sync_conflicts FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_radar TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workbook_tab_mappings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sheet_write_outbox TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.workbook_sync_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workbook_sync_conflicts TO authenticated;

-- Never grant authenticated/anon read or write on encrypted_credentials column
GRANT SELECT (
  id,
  squad_id,
  created_by,
  workbook_id,
  workbook_url,
  auth_mode,
  sync_interval_minutes,
  status_sync_mode,
  conflict_policy,
  auto_pin_fit_threshold,
  last_synced_at,
  is_enabled,
  created_at,
  updated_at
) ON public.workbook_connections TO authenticated;

GRANT INSERT (
  squad_id,
  created_by,
  workbook_id,
  workbook_url,
  auth_mode,
  sync_interval_minutes,
  status_sync_mode,
  conflict_policy,
  auto_pin_fit_threshold,
  is_enabled
) ON public.workbook_connections TO authenticated;

GRANT UPDATE (
  workbook_id,
  workbook_url,
  auth_mode,
  sync_interval_minutes,
  status_sync_mode,
  conflict_policy,
  auto_pin_fit_threshold,
  last_synced_at,
  is_enabled
) ON public.workbook_connections TO authenticated;

GRANT DELETE ON public.workbook_connections TO authenticated;

-- ============================================================================
-- 11. Supabase Realtime Registration (Guarded for Vanilla PG16)
-- ============================================================================

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'company_radar',
    'workbook_sync_logs',
    'workbook_sync_conflicts'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;
