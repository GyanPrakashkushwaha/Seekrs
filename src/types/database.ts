export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string;
          avatar_url: string | null;
          bio: string;
          target_roles: string[];
          graduation_window: string;
          timezone: string;
          github_url: string | null;
          linkedin_url: string | null;
          leetcode_url: string | null;
          portfolio_url: string | null;
          other_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string;
          avatar_url?: string | null;
          bio?: string;
          target_roles?: string[];
          graduation_window?: string;
          timezone?: string;
          github_url?: string | null;
          linkedin_url?: string | null;
          leetcode_url?: string | null;
          portfolio_url?: string | null;
          other_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string;
          avatar_url?: string | null;
          bio?: string;
          target_roles?: string[];
          graduation_window?: string;
          timezone?: string;
          github_url?: string | null;
          linkedin_url?: string | null;
          leetcode_url?: string | null;
          portfolio_url?: string | null;
          other_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      squads: {
        Row: {
          id: string;
          name: string;
          target_season: string;
          role_focus: string;
          invite_code: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          target_season?: string;
          role_focus?: string;
          invite_code: string;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          target_season?: string;
          role_focus?: string;
          invite_code?: string;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'squads_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      squad_members: {
        Row: {
          id: string;
          squad_id: string;
          user_id: string;
          role: 'owner' | 'member';
          resume_path: string | null;
          resume_file_name: string | null;
          resume_size_bytes: number | null;
          resume_updated_at: string | null;
          joined_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          user_id: string;
          role?: 'owner' | 'member';
          resume_path?: string | null;
          resume_file_name?: string | null;
          resume_size_bytes?: number | null;
          resume_updated_at?: string | null;
          joined_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          user_id?: string;
          role?: 'owner' | 'member';
          resume_path?: string | null;
          resume_file_name?: string | null;
          resume_size_bytes?: number | null;
          resume_updated_at?: string | null;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'squad_members_squad_id_fkey';
            columns: ['squad_id'];
            isOneToOne: false;
            referencedRelation: 'squads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'squad_members_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      jobs: {
        Row: {
          id: string;
          squad_id: string;
          created_by: string;
          url: string | null;
          normalized_url: string | null;
          company: string;
          title: string;
          location: string;
          work_mode: 'Remote' | 'Hybrid' | 'Onsite';
          compensation: string | null;
          deadline_at: string | null;
          notes: string;
          tags: string[];
          bucket: string;
          stage: string;
          eligibility: string;
          fit_score: number | null;
          sheet_tag: string;
          posted_deadline_raw: string;
          action_note: string;
          sheet_status: string;
          added_on: string | null;
          external_key: string | null;
          source_tab: string | null;
          source_row_number: number | null;
          last_synced_hash: string | null;
          last_pushed_at: string | null;
          is_archived_in_sheet: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          created_by: string;
          url?: string | null;
          normalized_url?: string | null;
          company: string;
          title: string;
          location?: string;
          work_mode?: 'Remote' | 'Hybrid' | 'Onsite';
          compensation?: string | null;
          deadline_at?: string | null;
          notes?: string;
          tags?: string[];
          bucket?: string;
          stage?: string;
          eligibility?: string;
          fit_score?: number | null;
          sheet_tag?: string;
          posted_deadline_raw?: string;
          action_note?: string;
          sheet_status?: string;
          added_on?: string | null;
          external_key?: string | null;
          source_tab?: string | null;
          source_row_number?: number | null;
          last_synced_hash?: string | null;
          last_pushed_at?: string | null;
          is_archived_in_sheet?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          created_by?: string;
          url?: string | null;
          normalized_url?: string | null;
          company?: string;
          title?: string;
          location?: string;
          work_mode?: 'Remote' | 'Hybrid' | 'Onsite';
          compensation?: string | null;
          deadline_at?: string | null;
          notes?: string;
          tags?: string[];
          bucket?: string;
          stage?: string;
          eligibility?: string;
          fit_score?: number | null;
          sheet_tag?: string;
          posted_deadline_raw?: string;
          action_note?: string;
          sheet_status?: string;
          added_on?: string | null;
          external_key?: string | null;
          source_tab?: string | null;
          source_row_number?: number | null;
          last_synced_hash?: string | null;
          last_pushed_at?: string | null;
          is_archived_in_sheet?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'jobs_squad_id_fkey';
            columns: ['squad_id'];
            isOneToOne: false;
            referencedRelation: 'squads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'jobs_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      job_pins: {
        Row: {
          id: string;
          squad_id: string;
          job_id: string;
          pinned_by: string;
          pin_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          job_id: string;
          pinned_by: string;
          pin_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          job_id?: string;
          pinned_by?: string;
          pin_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'job_pins_job_id_squad_id_fkey';
            columns: ['job_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      job_upvotes: {
        Row: {
          id: string;
          squad_id: string;
          job_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          job_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          job_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'job_upvotes_job_id_squad_id_fkey';
            columns: ['job_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      job_member_statuses: {
        Row: {
          id: string;
          squad_id: string;
          job_id: string;
          user_id: string;
          status: 'Not Applied' | 'Applied' | 'OA' | 'Interview' | 'Offer' | 'Rejected';
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          job_id: string;
          user_id: string;
          status?: 'Not Applied' | 'Applied' | 'OA' | 'Interview' | 'Offer' | 'Rejected';
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          job_id?: string;
          user_id?: string;
          status?: 'Not Applied' | 'Applied' | 'OA' | 'Interview' | 'Offer' | 'Rejected';
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'job_member_statuses_job_id_squad_id_fkey';
            columns: ['job_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      mock_proposals: {
        Row: {
          id: string;
          squad_id: string;
          created_by: string;
          title: string;
          focus_topic: 'DSA' | 'System Design' | 'Behavioral' | 'Resume Grill' | 'Custom';
          custom_topic: string | null;
          linked_job_id: string | null;
          interviewer_id: string;
          interviewee_id: string;
          observer_ids: string[];
          duration_minutes: 30 | 45 | 60;
          meeting_link: string | null;
          status: 'PROPOSED' | 'CHANGES_REQUESTED' | 'LOCKED' | 'COMPLETED' | 'CANCELLED';
          locked_slot_id: string | null;
          locked_at: string | null;
          version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          created_by: string;
          title: string;
          focus_topic: 'DSA' | 'System Design' | 'Behavioral' | 'Resume Grill' | 'Custom';
          custom_topic?: string | null;
          linked_job_id?: string | null;
          interviewer_id: string;
          interviewee_id: string;
          observer_ids?: string[];
          duration_minutes: 30 | 45 | 60;
          meeting_link?: string | null;
          status?: 'PROPOSED' | 'CHANGES_REQUESTED' | 'LOCKED' | 'COMPLETED' | 'CANCELLED';
          locked_slot_id?: string | null;
          locked_at?: string | null;
          version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          created_by?: string;
          title?: string;
          focus_topic?: 'DSA' | 'System Design' | 'Behavioral' | 'Resume Grill' | 'Custom';
          custom_topic?: string | null;
          linked_job_id?: string | null;
          interviewer_id?: string;
          interviewee_id?: string;
          observer_ids?: string[];
          duration_minutes?: 30 | 45 | 60;
          meeting_link?: string | null;
          status?: 'PROPOSED' | 'CHANGES_REQUESTED' | 'LOCKED' | 'COMPLETED' | 'CANCELLED';
          locked_slot_id?: string | null;
          locked_at?: string | null;
          version?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mock_proposals_linked_job_id_fkey';
            columns: ['linked_job_id'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['id'];
          },
        ];
      };
      mock_slots: {
        Row: {
          id: string;
          squad_id: string;
          proposal_id: string;
          slot_order: number;
          starts_at: string;
          ends_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          proposal_id: string;
          slot_order: number;
          starts_at: string;
          ends_at: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          proposal_id?: string;
          slot_order?: number;
          starts_at?: string;
          ends_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mock_slots_proposal_id_squad_id_fkey';
            columns: ['proposal_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'mock_proposals';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      mock_slot_availability: {
        Row: {
          id: string;
          squad_id: string;
          proposal_id: string;
          slot_id: string;
          user_id: string;
          status: 'AVAILABLE' | 'UNAVAILABLE';
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          proposal_id: string;
          slot_id: string;
          user_id: string;
          status: 'AVAILABLE' | 'UNAVAILABLE';
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          proposal_id?: string;
          slot_id?: string;
          user_id?: string;
          status?: 'AVAILABLE' | 'UNAVAILABLE';
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mock_slot_availability_slot_id_proposal_id_squad_id_fkey';
            columns: ['slot_id', 'proposal_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'mock_slots';
            referencedColumns: ['id', 'proposal_id', 'squad_id'];
          },
        ];
      };
      mock_approvals: {
        Row: {
          id: string;
          squad_id: string;
          proposal_id: string;
          user_id: string;
          decision: 'APPROVE' | 'DECLINE';
          comment: string | null;
          decided_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          proposal_id: string;
          user_id: string;
          decision: 'APPROVE' | 'DECLINE';
          comment?: string | null;
          decided_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          proposal_id?: string;
          user_id?: string;
          decision?: 'APPROVE' | 'DECLINE';
          comment?: string | null;
          decided_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mock_approvals_proposal_id_squad_id_fkey';
            columns: ['proposal_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'mock_proposals';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      mock_rubrics: {
        Row: {
          id: string;
          squad_id: string;
          proposal_id: string;
          author_id: string;
          problem_solving_score: number;
          communication_score: number;
          code_quality_score: number;
          technical_depth_score: number;
          overall_recommendation: 'Strong Hire' | 'Hire' | 'Lean Hire' | 'No Hire';
          strengths: string;
          areas_to_improve: string;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          proposal_id: string;
          author_id: string;
          problem_solving_score: number;
          communication_score: number;
          code_quality_score: number;
          technical_depth_score: number;
          overall_recommendation: 'Strong Hire' | 'Hire' | 'Lean Hire' | 'No Hire';
          strengths?: string;
          areas_to_improve?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          proposal_id?: string;
          author_id?: string;
          problem_solving_score?: number;
          communication_score?: number;
          code_quality_score?: number;
          technical_depth_score?: number;
          overall_recommendation?: 'Strong Hire' | 'Hire' | 'Lean Hire' | 'No Hire';
          strengths?: string;
          areas_to_improve?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'mock_rubrics_proposal_id_squad_id_fkey';
            columns: ['proposal_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'mock_proposals';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      interview_questions: {
        Row: {
          id: string;
          squad_id: string;
          created_by: string;
          title: string;
          prompt_markdown: string;
          company: string;
          linked_job_id: string | null;
          round_type: 'OA' | 'Technical' | 'System Design' | 'Behavioral';
          difficulty: 'Easy' | 'Medium' | 'Hard';
          tags: string[];
          solution_markdown: string;
          asked_at: string | null;
          external_key: string | null;
          source_tab: string | null;
          last_synced_hash: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          created_by: string;
          title: string;
          prompt_markdown: string;
          company: string;
          linked_job_id?: string | null;
          round_type: 'OA' | 'Technical' | 'System Design' | 'Behavioral';
          difficulty: 'Easy' | 'Medium' | 'Hard';
          tags?: string[];
          solution_markdown?: string;
          asked_at?: string | null;
          external_key?: string | null;
          source_tab?: string | null;
          last_synced_hash?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          created_by?: string;
          title?: string;
          prompt_markdown?: string;
          company?: string;
          linked_job_id?: string | null;
          round_type?: 'OA' | 'Technical' | 'System Design' | 'Behavioral';
          difficulty?: 'Easy' | 'Medium' | 'Hard';
          tags?: string[];
          solution_markdown?: string;
          asked_at?: string | null;
          external_key?: string | null;
          source_tab?: string | null;
          last_synced_hash?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'interview_questions_linked_job_id_fkey';
            columns: ['linked_job_id'];
            isOneToOne: false;
            referencedRelation: 'jobs';
            referencedColumns: ['id'];
          },
        ];
      };
      question_progress: {
        Row: {
          id: string;
          squad_id: string;
          question_id: string;
          user_id: string;
          status: 'UNSEEN' | 'SOLVED' | 'NEED_REVIEW';
          is_bookmarked: boolean;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          question_id: string;
          user_id: string;
          status?: 'UNSEEN' | 'SOLVED' | 'NEED_REVIEW';
          is_bookmarked?: boolean;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          question_id?: string;
          user_id?: string;
          status?: 'UNSEEN' | 'SOLVED' | 'NEED_REVIEW';
          is_bookmarked?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'question_progress_question_id_squad_id_fkey';
            columns: ['question_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'interview_questions';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      question_comments: {
        Row: {
          id: string;
          squad_id: string;
          question_id: string;
          parent_comment_id: string | null;
          author_id: string;
          body: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          question_id: string;
          parent_comment_id?: string | null;
          author_id: string;
          body: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          question_id?: string;
          parent_comment_id?: string | null;
          author_id?: string;
          body?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'question_comments_question_id_squad_id_fkey';
            columns: ['question_id', 'squad_id'];
            isOneToOne: false;
            referencedRelation: 'interview_questions';
            referencedColumns: ['id', 'squad_id'];
          },
        ];
      };
      resume_comments: {
        Row: {
          id: string;
          squad_id: string;
          target_user_id: string;
          author_id: string;
          anchor_section: string;
          page_number: number | null;
          body: string;
          status: 'OPEN' | 'RESOLVED';
          resolved_by: string | null;
          resolved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          target_user_id: string;
          author_id: string;
          anchor_section?: string;
          page_number?: number | null;
          body: string;
          status?: 'OPEN' | 'RESOLVED';
          resolved_by?: string | null;
          resolved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          target_user_id?: string;
          author_id?: string;
          anchor_section?: string;
          page_number?: number | null;
          body?: string;
          status?: 'OPEN' | 'RESOLVED';
          resolved_by?: string | null;
          resolved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      activity_events: {
        Row: {
          id: string;
          squad_id: string;
          actor_id: string;
          event_type:
            | 'SQUAD_CREATED'
            | 'MEMBER_JOINED'
            | 'JOB_POSTED'
            | 'JOB_PINNED'
            | 'JOB_STATUS_UPDATED'
            | 'JOB_OFFER_CELEBRATION'
            | 'MOCK_PROPOSED'
            | 'MOCK_APPROVED'
            | 'MOCK_DECLINED'
            | 'MOCK_SLOTS_RESET'
            | 'MOCK_LOCKED'
            | 'MOCK_RUBRIC_SUBMITTED'
            | 'QUESTION_POSTED'
            | 'QUESTION_SOLVED'
            | 'RESUME_UPLOADED'
            | 'RESUME_COMMENT_ADDED'
            | 'RESUME_COMMENT_RESOLVED'
            | 'RADAR_ADDED'
            | 'RADAR_UPDATED'
            | 'WORKBOOK_SYNCED';
          entity_type:
            | 'squad'
            | 'job'
            | 'mock_proposal'
            | 'interview_question'
            | 'resume'
            | 'company_radar'
            | 'workbook';
          entity_id: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          actor_id: string;
          event_type:
            | 'SQUAD_CREATED'
            | 'MEMBER_JOINED'
            | 'JOB_POSTED'
            | 'JOB_PINNED'
            | 'JOB_STATUS_UPDATED'
            | 'JOB_OFFER_CELEBRATION'
            | 'MOCK_PROPOSED'
            | 'MOCK_APPROVED'
            | 'MOCK_DECLINED'
            | 'MOCK_SLOTS_RESET'
            | 'MOCK_LOCKED'
            | 'MOCK_RUBRIC_SUBMITTED'
            | 'QUESTION_POSTED'
            | 'QUESTION_SOLVED'
            | 'RESUME_UPLOADED'
            | 'RESUME_COMMENT_ADDED'
            | 'RESUME_COMMENT_RESOLVED'
            | 'RADAR_ADDED'
            | 'RADAR_UPDATED'
            | 'WORKBOOK_SYNCED';
          entity_type:
            | 'squad'
            | 'job'
            | 'mock_proposal'
            | 'interview_question'
            | 'resume'
            | 'company_radar'
            | 'workbook';
          entity_id: string;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          actor_id?: string;
          event_type?:
            | 'SQUAD_CREATED'
            | 'MEMBER_JOINED'
            | 'JOB_POSTED'
            | 'JOB_PINNED'
            | 'JOB_STATUS_UPDATED'
            | 'JOB_OFFER_CELEBRATION'
            | 'MOCK_PROPOSED'
            | 'MOCK_APPROVED'
            | 'MOCK_DECLINED'
            | 'MOCK_SLOTS_RESET'
            | 'MOCK_LOCKED'
            | 'MOCK_RUBRIC_SUBMITTED'
            | 'QUESTION_POSTED'
            | 'QUESTION_SOLVED'
            | 'RESUME_UPLOADED'
            | 'RESUME_COMMENT_ADDED'
            | 'RESUME_COMMENT_RESOLVED'
            | 'RADAR_ADDED'
            | 'RADAR_UPDATED'
            | 'WORKBOOK_SYNCED';
          entity_type?:
            | 'squad'
            | 'job'
            | 'mock_proposal'
            | 'interview_question'
            | 'resume'
            | 'company_radar'
            | 'workbook';
          entity_id?: string;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'activity_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      external_stats_cache: {
        Row: {
          id: string;
          squad_id: string;
          user_id: string;
          provider: 'github' | 'leetcode';
          username: string;
          stats: Json;
          fetch_status: 'ok' | 'rate_limited' | 'not_found' | 'private' | 'error';
          error_message: string | null;
          fetched_at: string;
          expires_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          user_id: string;
          provider: 'github' | 'leetcode';
          username: string;
          stats?: Json;
          fetch_status?: 'ok' | 'rate_limited' | 'not_found' | 'private' | 'error';
          error_message?: string | null;
          fetched_at?: string;
          expires_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          user_id?: string;
          provider?: 'github' | 'leetcode';
          username?: string;
          stats?: Json;
          fetch_status?: 'ok' | 'rate_limited' | 'not_found' | 'private' | 'error';
          error_message?: string | null;
          fetched_at?: string;
          expires_at?: string;
        };
        Relationships: [];
      };
      company_radar: {
        Row: {
          id: string;
          squad_id: string;
          created_by: string;
          added_on: string | null;
          bucket: string;
          startup: string;
          stage: string;
          why_watch: string;
          careers_url: string | null;
          normalized_url: string | null;
          outreach_status: 'To Reach Out' | 'Contacted' | 'Replied' | 'Referral Secured' | 'Archived';
          owner_user_id: string | null;
          notes: string;
          external_key: string | null;
          source_tab: string | null;
          source_row_number: number | null;
          last_synced_hash: string | null;
          last_pushed_at: string | null;
          is_archived_in_sheet: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          created_by: string;
          added_on?: string | null;
          bucket?: string;
          startup: string;
          stage?: string;
          why_watch?: string;
          careers_url?: string | null;
          normalized_url?: string | null;
          outreach_status?: 'To Reach Out' | 'Contacted' | 'Replied' | 'Referral Secured' | 'Archived';
          owner_user_id?: string | null;
          notes?: string;
          external_key?: string | null;
          source_tab?: string | null;
          source_row_number?: number | null;
          last_synced_hash?: string | null;
          last_pushed_at?: string | null;
          is_archived_in_sheet?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          created_by?: string;
          added_on?: string | null;
          bucket?: string;
          startup?: string;
          stage?: string;
          why_watch?: string;
          careers_url?: string | null;
          normalized_url?: string | null;
          outreach_status?: 'To Reach Out' | 'Contacted' | 'Replied' | 'Referral Secured' | 'Archived';
          owner_user_id?: string | null;
          notes?: string;
          external_key?: string | null;
          source_tab?: string | null;
          source_row_number?: number | null;
          last_synced_hash?: string | null;
          last_pushed_at?: string | null;
          is_archived_in_sheet?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      workbook_connections: {
        Row: {
          id: string;
          squad_id: string;
          created_by: string;
          workbook_id: string;
          workbook_url: string;
          auth_mode: 'public_readonly' | 'service_account' | 'oauth';
          encrypted_credentials: string | null;
          sync_interval_minutes: number;
          status_sync_mode: 'squad_summary' | 'per_member_columns' | 'owner_status';
          conflict_policy: 'sheet_wins' | 'app_wins' | 'newest_wins';
          auto_pin_fit_threshold: number | null;
          last_synced_at: string | null;
          is_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          created_by: string;
          workbook_id: string;
          workbook_url: string;
          auth_mode?: 'public_readonly' | 'service_account' | 'oauth';
          encrypted_credentials?: string | null;
          sync_interval_minutes?: number;
          status_sync_mode?: 'squad_summary' | 'per_member_columns' | 'owner_status';
          conflict_policy?: 'sheet_wins' | 'app_wins' | 'newest_wins';
          auto_pin_fit_threshold?: number | null;
          last_synced_at?: string | null;
          is_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          created_by?: string;
          workbook_id?: string;
          workbook_url?: string;
          auth_mode?: 'public_readonly' | 'service_account' | 'oauth';
          encrypted_credentials?: string | null;
          sync_interval_minutes?: number;
          status_sync_mode?: 'squad_summary' | 'per_member_columns' | 'owner_status';
          conflict_policy?: 'sheet_wins' | 'app_wins' | 'newest_wins';
          auto_pin_fit_threshold?: number | null;
          last_synced_at?: string | null;
          is_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      workbook_tab_mappings: {
        Row: {
          id: string;
          connection_id: string;
          squad_id: string;
          tab_name: string;
          tab_type: 'opportunities' | 'radar' | 'questions' | 'ignore';
          column_map: Json;
          is_enabled: boolean;
          last_tab_sync_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          connection_id: string;
          squad_id: string;
          tab_name: string;
          tab_type?: 'opportunities' | 'radar' | 'questions' | 'ignore';
          column_map?: Json;
          is_enabled?: boolean;
          last_tab_sync_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          connection_id?: string;
          squad_id?: string;
          tab_name?: string;
          tab_type?: 'opportunities' | 'radar' | 'questions' | 'ignore';
          column_map?: Json;
          is_enabled?: boolean;
          last_tab_sync_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      sheet_write_outbox: {
        Row: {
          id: string;
          squad_id: string;
          entity_type: 'job' | 'radar';
          entity_id: string;
          operation: 'INSERT_ROW' | 'UPDATE_ROW';
          target_tab: string;
          payload: Json;
          status: 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED';
          attempts: number;
          next_retry_at: string;
          last_error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          entity_type: 'job' | 'radar';
          entity_id: string;
          operation: 'INSERT_ROW' | 'UPDATE_ROW';
          target_tab: string;
          payload?: Json;
          status?: 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED';
          attempts?: number;
          next_retry_at?: string;
          last_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          entity_type?: 'job' | 'radar';
          entity_id?: string;
          operation?: 'INSERT_ROW' | 'UPDATE_ROW';
          target_tab?: string;
          payload?: Json;
          status?: 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED';
          attempts?: number;
          next_retry_at?: string;
          last_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      workbook_sync_logs: {
        Row: {
          id: string;
          squad_id: string;
          direction: 'PULL' | 'PUSH' | 'TWO_WAY';
          status: 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'DRY_RUN';
          tabs_processed: string[];
          inserted_count: number;
          updated_count: number;
          pushed_count: number;
          archived_count: number;
          conflict_count: number;
          error_summary: string | null;
          started_at: string;
          finished_at: string | null;
        };
        Insert: {
          id?: string;
          squad_id: string;
          direction: 'PULL' | 'PUSH' | 'TWO_WAY';
          status?: 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'DRY_RUN';
          tabs_processed?: string[];
          inserted_count?: number;
          updated_count?: number;
          pushed_count?: number;
          archived_count?: number;
          conflict_count?: number;
          error_summary?: string | null;
          started_at?: string;
          finished_at?: string | null;
        };
        Update: {
          id?: string;
          squad_id?: string;
          direction?: 'PULL' | 'PUSH' | 'TWO_WAY';
          status?: 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'DRY_RUN';
          tabs_processed?: string[];
          inserted_count?: number;
          updated_count?: number;
          pushed_count?: number;
          archived_count?: number;
          conflict_count?: number;
          error_summary?: string | null;
          started_at?: string;
          finished_at?: string | null;
        };
        Relationships: [];
      };
      workbook_sync_conflicts: {
        Row: {
          id: string;
          squad_id: string;
          entity_type: 'job' | 'radar';
          entity_id: string;
          tab_name: string;
          sheet_snapshot: Json;
          app_snapshot: Json;
          resolved_choice: 'PENDING' | 'SHEET' | 'APP';
          resolved_by: string | null;
          resolved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          squad_id: string;
          entity_type: 'job' | 'radar';
          entity_id: string;
          tab_name: string;
          sheet_snapshot?: Json;
          app_snapshot?: Json;
          resolved_choice?: 'PENDING' | 'SHEET' | 'APP';
          resolved_by?: string | null;
          resolved_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          squad_id?: string;
          entity_type?: 'job' | 'radar';
          entity_id?: string;
          tab_name?: string;
          sheet_snapshot?: Json;
          app_snapshot?: Json;
          resolved_choice?: 'PENDING' | 'SHEET' | 'APP';
          resolved_by?: string | null;
          resolved_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_squad_member: {
        Args: { p_squad_id: string };
        Returns: boolean;
      };
      is_squad_owner: {
        Args: { p_squad_id: string };
        Returns: boolean;
      };
      create_squad_with_owner: {
        Args: {
          p_name: string;
          p_target_season?: string;
          p_role_focus?: string;
        };
        Returns: Database['public']['Tables']['squads']['Row'];
      };
      get_invite_preview: {
        Args: { p_invite_code: string };
        Returns: {
          squad_id: string;
          name: string;
          target_season: string;
          role_focus: string;
          member_count: number;
        }[];
      };
      join_squad_by_invite_code: {
        Args: { p_invite_code: string };
        Returns: Database['public']['Tables']['squads']['Row'];
      };
      evaluate_and_lock_mock_proposal: {
        Args: { p_proposal_id: string };
        Returns: Database['public']['Tables']['mock_proposals']['Row'];
      };
      cast_mock_decision: {
        Args: {
          p_proposal_id: string;
          p_decision: 'APPROVE' | 'DECLINE';
          p_comment?: string | null;
        };
        Returns: Database['public']['Tables']['mock_proposals']['Row'];
      };
      update_mock_slots_and_reset: {
        Args: {
          p_proposal_id: string;
          p_slots: Json;
        };
        Returns: Database['public']['Tables']['mock_proposals']['Row'];
      };
      toggle_mock_slot_availability: {
        Args: {
          p_slot_id: string;
          p_status: 'AVAILABLE' | 'UNAVAILABLE';
        };
        Returns: Database['public']['Tables']['mock_slot_availability']['Row'];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type PublicTableName = keyof Database['public']['Tables'];
export type TableRow<T extends PublicTableName> = Database['public']['Tables'][T]['Row'];
export type TableInsert<T extends PublicTableName> = Database['public']['Tables'][T]['Insert'];
export type TableUpdate<T extends PublicTableName> = Database['public']['Tables'][T]['Update'];
