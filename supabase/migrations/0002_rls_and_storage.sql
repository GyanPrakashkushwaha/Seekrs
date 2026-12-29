-- 0002_rls_and_storage.sql
-- Security helpers, RLS policies on all 18 tables, private resumes bucket + storage policies

-- ============================================================================
-- Security Helper Functions
-- ============================================================================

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

REVOKE ALL ON FUNCTION public.is_squad_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_squad_member(uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_squad_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_squad_owner(uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.try_parse_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_parse_uuid(text) TO anon, authenticated;

-- ============================================================================
-- Enable Row-Level Security on All 18 Tables
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_upvotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_member_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_slot_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_rubrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resume_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_stats_cache ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 1. profiles
-- ============================================================================

CREATE POLICY profiles_select ON public.profiles
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL AND (
      auth.uid() = id
      OR EXISTS (
        SELECT 1
        FROM public.squad_members m1
        JOIN public.squad_members m2 ON m1.squad_id = m2.squad_id
        WHERE m1.user_id = auth.uid()
          AND m2.user_id = profiles.id
      )
    )
  );

CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE
  USING (auth.uid() IS NOT NULL AND auth.uid() = id)
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY profiles_delete ON public.profiles
  FOR DELETE
  USING (auth.uid() IS NOT NULL AND auth.uid() = id);

-- ============================================================================
-- 2. squads
-- ============================================================================

CREATE POLICY squads_select ON public.squads
  FOR SELECT
  USING (public.is_squad_member(id));

CREATE POLICY squads_insert ON public.squads
  FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND created_by = auth.uid());

CREATE POLICY squads_update ON public.squads
  FOR UPDATE
  USING (public.is_squad_owner(id))
  WITH CHECK (public.is_squad_owner(id));

CREATE POLICY squads_delete ON public.squads
  FOR DELETE
  USING (public.is_squad_owner(id));

-- ============================================================================
-- 3. squad_members (inserts strictly via create_squad_with_owner / join_squad_by_invite_code)
-- ============================================================================

CREATE POLICY squad_members_select ON public.squad_members
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY squad_members_insert ON public.squad_members
  FOR INSERT
  WITH CHECK (false);

CREATE POLICY squad_members_update ON public.squad_members
  FOR UPDATE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid())
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY squad_members_delete ON public.squad_members
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (user_id = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 4. jobs
-- ============================================================================

CREATE POLICY jobs_select ON public.jobs
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY jobs_insert ON public.jobs
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND created_by = auth.uid());

CREATE POLICY jobs_update ON public.jobs
  FOR UPDATE
  USING (public.is_squad_member(squad_id))
  WITH CHECK (public.is_squad_member(squad_id));

CREATE POLICY jobs_delete ON public.jobs
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 5. job_pins
-- ============================================================================

CREATE POLICY job_pins_select ON public.job_pins
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY job_pins_insert ON public.job_pins
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND pinned_by = auth.uid());

CREATE POLICY job_pins_update ON public.job_pins
  FOR UPDATE
  USING (public.is_squad_member(squad_id))
  WITH CHECK (public.is_squad_member(squad_id));

CREATE POLICY job_pins_delete ON public.job_pins
  FOR DELETE
  USING (public.is_squad_member(squad_id));

-- ============================================================================
-- 6. job_upvotes
-- ============================================================================

CREATE POLICY job_upvotes_select ON public.job_upvotes
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY job_upvotes_insert ON public.job_upvotes
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY job_upvotes_update ON public.job_upvotes
  FOR UPDATE
  USING (false)
  WITH CHECK (false);

CREATE POLICY job_upvotes_delete ON public.job_upvotes
  FOR DELETE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid());

-- ============================================================================
-- 7. job_member_statuses
-- ============================================================================

CREATE POLICY job_member_statuses_select ON public.job_member_statuses
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY job_member_statuses_insert ON public.job_member_statuses
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY job_member_statuses_update ON public.job_member_statuses
  FOR UPDATE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid())
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY job_member_statuses_delete ON public.job_member_statuses
  FOR DELETE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid());

-- ============================================================================
-- 8. mock_proposals
-- ============================================================================

CREATE POLICY mock_proposals_select ON public.mock_proposals
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY mock_proposals_insert ON public.mock_proposals
  FOR INSERT
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND created_by = auth.uid()
    AND status = 'PROPOSED'
    AND locked_slot_id IS NULL
    AND locked_at IS NULL
    AND version = 1
  );

CREATE POLICY mock_proposals_update ON public.mock_proposals
  FOR UPDATE
  USING (
    public.is_squad_member(squad_id)
    AND auth.uid() IN (created_by, interviewer_id, interviewee_id)
  )
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND auth.uid() IN (created_by, interviewer_id, interviewee_id)
  );

CREATE POLICY mock_proposals_delete ON public.mock_proposals
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 9. mock_slots
-- ============================================================================

CREATE POLICY mock_slots_select ON public.mock_slots
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY mock_slots_insert ON public.mock_slots
  FOR INSERT
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_slots.squad_id
        AND mp.status IN ('PROPOSED', 'CHANGES_REQUESTED')
        AND auth.uid() IN (mp.created_by, mp.interviewer_id, mp.interviewee_id)
    )
  );

CREATE POLICY mock_slots_update ON public.mock_slots
  FOR UPDATE
  USING (false)
  WITH CHECK (false);

CREATE POLICY mock_slots_delete ON public.mock_slots
  FOR DELETE
  USING (false);

-- ============================================================================
-- 10. mock_slot_availability
-- ============================================================================

CREATE POLICY mock_slot_availability_select ON public.mock_slot_availability
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY mock_slot_availability_insert ON public.mock_slot_availability
  FOR INSERT
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_slot_availability.squad_id
        AND mp.status IN ('PROPOSED', 'CHANGES_REQUESTED')
    )
  );

CREATE POLICY mock_slot_availability_update ON public.mock_slot_availability
  FOR UPDATE
  USING (
    public.is_squad_member(squad_id)
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_slot_availability.squad_id
        AND mp.status IN ('PROPOSED', 'CHANGES_REQUESTED')
    )
  )
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_slot_availability.squad_id
        AND mp.status IN ('PROPOSED', 'CHANGES_REQUESTED')
    )
  );

CREATE POLICY mock_slot_availability_delete ON public.mock_slot_availability
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_slot_availability.squad_id
        AND mp.status IN ('PROPOSED', 'CHANGES_REQUESTED')
    )
  );

-- ============================================================================
-- 11. mock_approvals (mutations exclusively via RPCs)
-- ============================================================================

CREATE POLICY mock_approvals_select ON public.mock_approvals
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY mock_approvals_insert ON public.mock_approvals
  FOR INSERT
  WITH CHECK (false);

CREATE POLICY mock_approvals_update ON public.mock_approvals
  FOR UPDATE
  USING (false)
  WITH CHECK (false);

CREATE POLICY mock_approvals_delete ON public.mock_approvals
  FOR DELETE
  USING (false);

-- ============================================================================
-- 12. mock_rubrics
-- ============================================================================

CREATE POLICY mock_rubrics_select ON public.mock_rubrics
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY mock_rubrics_insert ON public.mock_rubrics
  FOR INSERT
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.mock_proposals mp
      WHERE mp.id = proposal_id
        AND mp.squad_id = mock_rubrics.squad_id
        AND mp.status IN ('LOCKED', 'COMPLETED')
    )
  );

CREATE POLICY mock_rubrics_update ON public.mock_rubrics
  FOR UPDATE
  USING (public.is_squad_member(squad_id) AND author_id = auth.uid())
  WITH CHECK (public.is_squad_member(squad_id) AND author_id = auth.uid());

CREATE POLICY mock_rubrics_delete ON public.mock_rubrics
  FOR DELETE
  USING (public.is_squad_member(squad_id) AND author_id = auth.uid());

-- ============================================================================
-- 13. interview_questions
-- ============================================================================

CREATE POLICY interview_questions_select ON public.interview_questions
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY interview_questions_insert ON public.interview_questions
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND created_by = auth.uid());

CREATE POLICY interview_questions_update ON public.interview_questions
  FOR UPDATE
  USING (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  )
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  );

CREATE POLICY interview_questions_delete ON public.interview_questions
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (created_by = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 14. question_progress
-- ============================================================================

CREATE POLICY question_progress_select ON public.question_progress
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY question_progress_insert ON public.question_progress
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY question_progress_update ON public.question_progress
  FOR UPDATE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid())
  WITH CHECK (public.is_squad_member(squad_id) AND user_id = auth.uid());

CREATE POLICY question_progress_delete ON public.question_progress
  FOR DELETE
  USING (public.is_squad_member(squad_id) AND user_id = auth.uid());

-- ============================================================================
-- 15. question_comments
-- ============================================================================

CREATE POLICY question_comments_select ON public.question_comments
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY question_comments_insert ON public.question_comments
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND author_id = auth.uid());

CREATE POLICY question_comments_update ON public.question_comments
  FOR UPDATE
  USING (public.is_squad_member(squad_id) AND author_id = auth.uid())
  WITH CHECK (public.is_squad_member(squad_id) AND author_id = auth.uid());

CREATE POLICY question_comments_delete ON public.question_comments
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (author_id = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 16. resume_comments
-- ============================================================================

CREATE POLICY resume_comments_select ON public.resume_comments
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY resume_comments_insert ON public.resume_comments
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND author_id = auth.uid());

CREATE POLICY resume_comments_update ON public.resume_comments
  FOR UPDATE
  USING (
    public.is_squad_member(squad_id)
    AND (author_id = auth.uid() OR target_user_id = auth.uid())
  )
  WITH CHECK (
    public.is_squad_member(squad_id)
    AND (author_id = auth.uid() OR target_user_id = auth.uid())
  );

CREATE POLICY resume_comments_delete ON public.resume_comments
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (author_id = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- 17. activity_events (immutable audit log)
-- ============================================================================

CREATE POLICY activity_events_select ON public.activity_events
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY activity_events_insert ON public.activity_events
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id) AND actor_id = auth.uid());

CREATE POLICY activity_events_update ON public.activity_events
  FOR UPDATE
  USING (false)
  WITH CHECK (false);

CREATE POLICY activity_events_delete ON public.activity_events
  FOR DELETE
  USING (false);

-- ============================================================================
-- 18. external_stats_cache
-- ============================================================================

CREATE POLICY external_stats_cache_select ON public.external_stats_cache
  FOR SELECT
  USING (public.is_squad_member(squad_id));

CREATE POLICY external_stats_cache_insert ON public.external_stats_cache
  FOR INSERT
  WITH CHECK (public.is_squad_member(squad_id));

CREATE POLICY external_stats_cache_update ON public.external_stats_cache
  FOR UPDATE
  USING (public.is_squad_member(squad_id))
  WITH CHECK (public.is_squad_member(squad_id));

CREATE POLICY external_stats_cache_delete ON public.external_stats_cache
  FOR DELETE
  USING (
    public.is_squad_member(squad_id)
    AND (user_id = auth.uid() OR public.is_squad_owner(squad_id))
  );

-- ============================================================================
-- Private 'resumes' Bucket & storage.objects RLS Policies
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('resumes', 'resumes', false, 10485760, ARRAY['application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf'];

CREATE POLICY resumes_storage_select ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'resumes'
    AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))
  );

CREATE POLICY resumes_storage_insert ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 2
    AND lower(name) LIKE '%.pdf'
    AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

CREATE POLICY resumes_storage_update ON storage.objects
  FOR UPDATE
  USING (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 2
    AND lower(name) LIKE '%.pdf'
    AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (storage.foldername(name))[2] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 2
    AND lower(name) LIKE '%.pdf'
    AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

CREATE POLICY resumes_storage_delete ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'resumes'
    AND array_length(storage.foldername(name), 1) = 2
    AND public.is_squad_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (storage.foldername(name))[2] = auth.uid()::text
  );
