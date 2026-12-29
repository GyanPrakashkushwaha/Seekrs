import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { QuestionComment, QuestionProgress } from '@/types/domain';
import {
  buildCommentTree,
  calculateSquadCoverage,
  type QuestionAuthorProfile,
  type QuestionLinkedJob,
  type QuestionWithDetails,
  type SquadCoverageStats,
} from '@/components/questions/question-utils';

export interface QuestionVaultData {
  questions: QuestionWithDetails[];
  jobs: QuestionLinkedJob[];
  members: QuestionAuthorProfile[];
  coverage: SquadCoverageStats;
}

export async function getQuestionVaultData(
  squadId: string,
  viewerUserId: string,
): Promise<QuestionVaultData> {
  const supabase = await createClient();

  const [questionsRes, progressRes, commentsRes, membersRes, jobsRes] = await Promise.all([
    supabase
      .from('interview_questions')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
    supabase.from('question_progress').select('*').eq('squad_id', squadId),
    supabase
      .from('question_comments')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: true }),
    supabase
      .from('squad_members')
      .select('user_id, profile:profiles!squad_members_user_id_fkey(id, display_name, avatar_url)')
      .eq('squad_id', squadId),
    supabase
      .from('jobs')
      .select('id, company, title, work_mode')
      .eq('squad_id', squadId)
      .order('company', { ascending: true }),
  ]);

  if (questionsRes.error) {
    throw new Error(`Failed to load interview questions: ${questionsRes.error.message}`);
  }

  const members: QuestionAuthorProfile[] = [];
  const profilesById = new Map<string, QuestionAuthorProfile>();

  for (const row of membersRes.data ?? []) {
    const rawProfile = row.profile as
      | { id: string; display_name: string; avatar_url: string | null }
      | Array<{ id: string; display_name: string; avatar_url: string | null }>
      | null;
    const profileObj = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const author: QuestionAuthorProfile = profileObj ?? {
      id: row.user_id,
      display_name: 'Squad Member',
      avatar_url: null,
    };
    members.push(author);
    profilesById.set(author.id, author);
  }

  const jobs: QuestionLinkedJob[] = (jobsRes.data ?? []).map((j) => ({
    id: j.id,
    company: j.company,
    title: j.title,
    work_mode: j.work_mode,
  }));
  const jobsById = new Map<string, QuestionLinkedJob>(jobs.map((j) => [j.id, j]));

  const progressByQuestion = new Map<string, QuestionProgress[]>();
  for (const p of progressRes.data ?? []) {
    const list = progressByQuestion.get(p.question_id) ?? [];
    list.push(p);
    progressByQuestion.set(p.question_id, list);
  }

  const commentsByQuestion = new Map<string, QuestionComment[]>();
  for (const c of commentsRes.data ?? []) {
    const list = commentsByQuestion.get(c.question_id) ?? [];
    list.push(c);
    commentsByQuestion.set(c.question_id, list);
  }

  const questions: QuestionWithDetails[] = (questionsRes.data ?? []).map((q) => {
    const progressList = progressByQuestion.get(q.id) ?? [];
    const viewerProgress = progressList.find((p) => p.user_id === viewerUserId) ?? null;
    const rawComments = commentsByQuestion.get(q.id) ?? [];
    const commentTree = buildCommentTree(rawComments, profilesById);

    return {
      ...q,
      author: profilesById.get(q.created_by) ?? {
        id: q.created_by,
        display_name: 'Squad Member',
        avatar_url: null,
      },
      linkedJob: q.linked_job_id ? (jobsById.get(q.linked_job_id) ?? null) : null,
      progressByUser: progressList,
      viewerProgress,
      solvedCount: progressList.filter((p) => p.status === 'SOLVED').length,
      commentCount: rawComments.length,
      comments: commentTree,
    };
  });

  const coverage = calculateSquadCoverage(questions, viewerUserId);

  return {
    questions,
    jobs,
    members,
    coverage,
  };
}
