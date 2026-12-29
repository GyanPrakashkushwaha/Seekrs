-- 0003_rpcs.sql
-- Atomic PostgreSQL RPCs with SECURITY DEFINER and SELECT ... FOR UPDATE concurrency control

-- ============================================================================
-- 1. create_squad_with_owner
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_squad_with_owner(
  p_name text,
  p_target_season text DEFAULT '',
  p_role_focus text DEFAULT ''
)
RETURNS public.squads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_name text;
  v_season text;
  v_focus text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
  v_attempt integer := 0;
  v_i integer;
  v_squad public.squads;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  v_name := trim(COALESCE(p_name, ''));
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'INVALID_SQUAD_NAME' USING ERRCODE = '22023';
  END IF;

  v_season := left(trim(COALESCE(p_target_season, '')), 80);
  v_focus := left(trim(COALESCE(p_role_focus, '')), 120);

  INSERT INTO public.profiles (id)
  VALUES (v_uid)
  ON CONFLICT (id) DO NOTHING;

  LOOP
    v_attempt := v_attempt + 1;
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    FOR v_i IN 0..7 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_i) % 32) + 1, 1);
    END LOOP;

    BEGIN
      INSERT INTO public.squads (name, target_season, role_focus, invite_code, created_by)
      VALUES (v_name, v_season, v_focus, v_code, v_uid)
      RETURNING * INTO v_squad;
      EXIT;
    EXCEPTION
      WHEN unique_violation THEN
        IF v_attempt >= 10 THEN
          RAISE;
        END IF;
    END;
  END LOOP;

  INSERT INTO public.squad_members (squad_id, user_id, role)
  VALUES (v_squad.id, v_uid, 'owner');

  INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
  VALUES (
    v_squad.id,
    v_uid,
    'SQUAD_CREATED',
    'squad',
    v_squad.id,
    jsonb_build_object(
      'name', v_squad.name,
      'targetPath', '/s/' || v_squad.id::text || '/jobs'
    )
  );

  RETURN v_squad;
END;
$$;

-- ============================================================================
-- 2. get_invite_preview
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_invite_preview(p_invite_code text)
RETURNS TABLE (
  squad_id uuid,
  name text,
  target_season text,
  role_focus text,
  member_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id AS squad_id,
    s.name,
    s.target_season,
    s.role_focus,
    COUNT(sm.id)::bigint AS member_count
  FROM public.squads s
  LEFT JOIN public.squad_members sm ON sm.squad_id = s.id
  WHERE s.invite_code = upper(trim(COALESCE(p_invite_code, '')))
  GROUP BY s.id, s.name, s.target_season, s.role_focus;
$$;

-- ============================================================================
-- 3. join_squad_by_invite_code
-- ============================================================================

CREATE OR REPLACE FUNCTION public.join_squad_by_invite_code(p_invite_code text)
RETURNS public.squads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_squad public.squads;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  v_code := upper(trim(COALESCE(p_invite_code, '')));
  IF v_code = '' THEN
    RAISE EXCEPTION 'INVALID_INVITE_CODE' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_squad
  FROM public.squads
  WHERE invite_code = v_code
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_INVITE_CODE' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.profiles (id)
  VALUES (v_uid)
  ON CONFLICT (id) DO NOTHING;

  IF EXISTS (
    SELECT 1 FROM public.squad_members sm
    WHERE sm.squad_id = v_squad.id AND sm.user_id = v_uid
  ) THEN
    RETURN v_squad;
  END IF;

  INSERT INTO public.squad_members (squad_id, user_id, role)
  VALUES (v_squad.id, v_uid, 'member')
  ON CONFLICT (squad_id, user_id) DO NOTHING;

  INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
  VALUES (
    v_squad.id,
    v_uid,
    'MEMBER_JOINED',
    'squad',
    v_squad.id,
    jsonb_build_object(
      'squadName', v_squad.name,
      'targetPath', '/s/' || v_squad.id::text || '/roster?member=' || v_uid::text
    )
  );

  RETURN v_squad;
END;
$$;

-- ============================================================================
-- 4. evaluate_and_lock_mock_proposal
-- ============================================================================

CREATE OR REPLACE FUNCTION public.evaluate_and_lock_mock_proposal(p_proposal_id uuid)
RETURNS public.mock_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_proposal public.mock_proposals;
  v_has_decline boolean;
  v_approve_count integer;
  v_winning_slot public.mock_slots;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proposal
  FROM public.mock_proposals
  WHERE id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOCK_PROPOSAL_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_squad_member(v_proposal.squad_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_proposal.status IN ('LOCKED', 'COMPLETED', 'CANCELLED') THEN
    RETURN v_proposal;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.mock_approvals ma
    WHERE ma.proposal_id = v_proposal.id
      AND ma.user_id IN (v_proposal.interviewer_id, v_proposal.interviewee_id)
      AND ma.decision = 'DECLINE'
  ) INTO v_has_decline;

  IF v_has_decline THEN
    IF v_proposal.status <> 'CHANGES_REQUESTED' THEN
      UPDATE public.mock_proposals
      SET status = 'CHANGES_REQUESTED', updated_at = now()
      WHERE id = v_proposal.id
      RETURNING * INTO v_proposal;
    END IF;
    RETURN v_proposal;
  END IF;

  SELECT COUNT(*)::integer INTO v_approve_count
  FROM public.mock_approvals ma
  WHERE ma.proposal_id = v_proposal.id
    AND ma.user_id IN (v_proposal.interviewer_id, v_proposal.interviewee_id)
    AND ma.decision = 'APPROVE';

  IF v_approve_count < 2 THEN
    RETURN v_proposal;
  END IF;

  SELECT ms.* INTO v_winning_slot
  FROM public.mock_slots ms
  WHERE ms.proposal_id = v_proposal.id
    AND EXISTS (
      SELECT 1 FROM public.mock_slot_availability a1
      WHERE a1.slot_id = ms.id
        AND a1.user_id = v_proposal.interviewer_id
        AND a1.status = 'AVAILABLE'
    )
    AND EXISTS (
      SELECT 1 FROM public.mock_slot_availability a2
      WHERE a2.slot_id = ms.id
        AND a2.user_id = v_proposal.interviewee_id
        AND a2.status = 'AVAILABLE'
    )
  ORDER BY ms.starts_at ASC, ms.slot_order ASC, ms.id ASC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.mock_proposals
    SET
      status = 'LOCKED',
      locked_slot_id = v_winning_slot.id,
      locked_at = now(),
      version = version + 1,
      updated_at = now()
    WHERE id = v_proposal.id
    RETURNING * INTO v_proposal;

    INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
    VALUES (
      v_proposal.squad_id,
      v_uid,
      'MOCK_LOCKED',
      'mock_proposal',
      v_proposal.id,
      jsonb_build_object(
        'title', v_proposal.title,
        'locked_slot_id', v_winning_slot.id,
        'starts_at', v_winning_slot.starts_at,
        'ends_at', v_winning_slot.ends_at,
        'targetPath', '/s/' || v_proposal.squad_id::text || '/mocks?mock=' || v_proposal.id::text
      )
    );
  END IF;

  RETURN v_proposal;
END;
$$;

-- ============================================================================
-- 5. cast_mock_decision
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cast_mock_decision(
  p_proposal_id uuid,
  p_decision text,
  p_comment text DEFAULT NULL
)
RETURNS public.mock_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_proposal public.mock_proposals;
  v_comment text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('APPROVE', 'DECLINE') THEN
    RAISE EXCEPTION 'INVALID_DECISION' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_proposal
  FROM public.mock_proposals
  WHERE id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOCK_PROPOSAL_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_squad_member(v_proposal.squad_id)
     OR v_uid NOT IN (v_proposal.interviewer_id, v_proposal.interviewee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN_REQUIRED_PARTICIPANT_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_proposal.status NOT IN ('PROPOSED', 'CHANGES_REQUESTED') THEN
    RAISE EXCEPTION 'PROPOSAL_ALREADY_FINALIZED' USING ERRCODE = 'P0001';
  END IF;

  v_comment := NULLIF(left(trim(COALESCE(p_comment, '')), 1000), '');

  INSERT INTO public.mock_approvals (squad_id, proposal_id, user_id, decision, comment, decided_at)
  VALUES (v_proposal.squad_id, v_proposal.id, v_uid, p_decision, v_comment, now())
  ON CONFLICT (proposal_id, user_id) DO UPDATE SET
    decision = EXCLUDED.decision,
    comment = EXCLUDED.comment,
    decided_at = EXCLUDED.decided_at;

  IF p_decision = 'DECLINE' THEN
    DELETE FROM public.mock_approvals
    WHERE proposal_id = v_proposal.id
      AND user_id <> v_uid;

    UPDATE public.mock_proposals
    SET status = 'CHANGES_REQUESTED', updated_at = now()
    WHERE id = v_proposal.id
    RETURNING * INTO v_proposal;

    INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
    VALUES (
      v_proposal.squad_id,
      v_uid,
      'MOCK_DECLINED',
      'mock_proposal',
      v_proposal.id,
      jsonb_build_object(
        'title', v_proposal.title,
        'comment', v_comment,
        'targetPath', '/s/' || v_proposal.squad_id::text || '/mocks?mock=' || v_proposal.id::text
      )
    );

    RETURN v_proposal;
  END IF;

  IF v_proposal.status = 'CHANGES_REQUESTED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.mock_approvals ma
      WHERE ma.proposal_id = v_proposal.id AND ma.decision = 'DECLINE'
    ) THEN
      UPDATE public.mock_proposals
      SET status = 'PROPOSED', updated_at = now()
      WHERE id = v_proposal.id;
    END IF;
  END IF;

  INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
  VALUES (
    v_proposal.squad_id,
    v_uid,
    'MOCK_APPROVED',
    'mock_proposal',
    v_proposal.id,
    jsonb_build_object(
      'title', v_proposal.title,
      'targetPath', '/s/' || v_proposal.squad_id::text || '/mocks?mock=' || v_proposal.id::text
    )
  );

  RETURN public.evaluate_and_lock_mock_proposal(v_proposal.id);
END;
$$;

-- ============================================================================
-- 6. update_mock_slots_and_reset
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_mock_slots_and_reset(
  p_proposal_id uuid,
  p_slots jsonb
)
RETURNS public.mock_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_proposal public.mock_proposals;
  v_slot_count integer;
  v_elem jsonb;
  v_order integer := 0;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proposal
  FROM public.mock_proposals
  WHERE id = p_proposal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOCK_PROPOSAL_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_squad_member(v_proposal.squad_id)
     OR v_uid NOT IN (v_proposal.created_by, v_proposal.interviewer_id, v_proposal.interviewee_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_proposal.status NOT IN ('PROPOSED', 'CHANGES_REQUESTED') THEN
    RAISE EXCEPTION 'CANNOT_EDIT_FINALIZED_SLOTS' USING ERRCODE = 'P0001';
  END IF;

  IF p_slots IS NULL OR jsonb_typeof(p_slots) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_SLOTS_PAYLOAD' USING ERRCODE = '22023';
  END IF;

  v_slot_count := jsonb_array_length(p_slots);
  IF v_slot_count < 2 OR v_slot_count > 4 THEN
    RAISE EXCEPTION 'SLOTS_COUNT_MUST_BE_2_TO_4' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.mock_approvals WHERE proposal_id = v_proposal.id;
  DELETE FROM public.mock_slot_availability WHERE proposal_id = v_proposal.id;
  DELETE FROM public.mock_slots WHERE proposal_id = v_proposal.id;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(p_slots)
  LOOP
    v_order := v_order + 1;
    v_starts_at := (v_elem->>'starts_at')::timestamptz;
    v_ends_at := (v_elem->>'ends_at')::timestamptz;

    IF v_starts_at IS NULL OR v_ends_at IS NULL OR v_ends_at <= v_starts_at THEN
      RAISE EXCEPTION 'INVALID_SLOT_RANGE' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.mock_slots (squad_id, proposal_id, slot_order, starts_at, ends_at)
    VALUES (v_proposal.squad_id, v_proposal.id, v_order, v_starts_at, v_ends_at);
  END LOOP;

  UPDATE public.mock_proposals
  SET
    status = 'PROPOSED',
    locked_slot_id = NULL,
    locked_at = NULL,
    version = version + 1,
    updated_at = now()
  WHERE id = v_proposal.id
  RETURNING * INTO v_proposal;

  INSERT INTO public.activity_events (squad_id, actor_id, event_type, entity_type, entity_id, metadata)
  VALUES (
    v_proposal.squad_id,
    v_uid,
    'MOCK_SLOTS_RESET',
    'mock_proposal',
    v_proposal.id,
    jsonb_build_object(
      'title', v_proposal.title,
      'slotCount', v_slot_count,
      'targetPath', '/s/' || v_proposal.squad_id::text || '/mocks?mock=' || v_proposal.id::text
    )
  );

  RETURN v_proposal;
END;
$$;

-- ============================================================================
-- 7. toggle_mock_slot_availability
-- ============================================================================

CREATE OR REPLACE FUNCTION public.toggle_mock_slot_availability(
  p_slot_id uuid,
  p_status text
)
RETURNS public.mock_slot_availability
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_slot public.mock_slots;
  v_proposal public.mock_proposals;
  v_avail public.mock_slot_availability;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('AVAILABLE', 'UNAVAILABLE') THEN
    RAISE EXCEPTION 'INVALID_AVAILABILITY_STATUS' USING ERRCODE = '22023';
  END IF;

  SELECT ms.* INTO v_slot
  FROM public.mock_slots ms
  WHERE ms.id = p_slot_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOCK_SLOT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT mp.* INTO v_proposal
  FROM public.mock_proposals mp
  WHERE mp.id = v_slot.proposal_id
  FOR UPDATE;

  IF NOT public.is_squad_member(v_proposal.squad_id) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF v_uid NOT IN (v_proposal.interviewer_id, v_proposal.interviewee_id)
     AND NOT (v_uid = ANY(v_proposal.observer_ids)) THEN
    RAISE EXCEPTION 'FORBIDDEN_PARTICIPANT_ONLY' USING ERRCODE = '42501';
  END IF;

  IF v_proposal.status NOT IN ('PROPOSED', 'CHANGES_REQUESTED') THEN
    RAISE EXCEPTION 'PROPOSAL_ALREADY_FINALIZED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.mock_slot_availability (squad_id, proposal_id, slot_id, user_id, status)
  VALUES (v_proposal.squad_id, v_proposal.id, v_slot.id, v_uid, p_status)
  ON CONFLICT (slot_id, user_id) DO UPDATE SET
    status = EXCLUDED.status,
    updated_at = now()
  RETURNING * INTO v_avail;

  PERFORM public.evaluate_and_lock_mock_proposal(v_proposal.id);

  RETURN v_avail;
END;
$$;

-- ============================================================================
-- RPC Execute Permissions
-- ============================================================================

REVOKE ALL ON FUNCTION public.create_squad_with_owner(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_squad_with_owner(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.join_squad_by_invite_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_squad_by_invite_code(text) TO authenticated;

REVOKE ALL ON FUNCTION public.evaluate_and_lock_mock_proposal(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_and_lock_mock_proposal(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cast_mock_decision(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cast_mock_decision(uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_mock_slots_and_reset(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_mock_slots_and_reset(uuid, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.toggle_mock_slot_availability(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.toggle_mock_slot_availability(uuid, text) TO authenticated;
