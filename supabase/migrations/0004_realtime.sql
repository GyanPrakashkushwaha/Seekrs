-- 0004_realtime.sql
-- Guarded Supabase Realtime publication registration (safe in vanilla Docker PostgreSQL 16)

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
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
    'squad_members'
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
