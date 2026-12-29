import type { Job, JobStatus, WorkMode } from '@/types/domain';
import { normalizeJobUrl } from '@/lib/validators/common';

export const HOURS_48_MS = 48 * 60 * 60 * 1000;
export const DAYS_7_MS = 7 * 24 * 60 * 60 * 1000;
export const DAYS_14_MS = 14 * 24 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type DeadlineUrgency =
  | 'expired'
  | 'urgent'
  | 'warning'
  | 'upcoming'
  | 'later'
  | 'none';

export type JobSortOption =
  | 'pinned'
  | 'deadline'
  | 'upvotes'
  | 'company'
  | 'my_status';

export type JobBoardView = 'board' | 'matrix' | 'agenda';

export interface SquadJobMember {
  userId: string;
  role: 'owner' | 'member';
  displayName: string;
  avatarUrl: string | null;
  timezone: string;
}

export interface JobBoardItem {
  id: string;
  squadId: string;
  createdBy: string;
  url: string | null;
  normalizedUrl: string | null;
  company: string;
  title: string;
  location: string;
  workMode: WorkMode;
  compensation: string | null;
  deadlineAt: string | null;
  notes: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  isPinned: boolean;
  pinOrder: number | null;
  pinnedBy: string | null;
  upvotesCount: number;
  hasUserUpvoted: boolean;
  myStatus: JobStatus;
  memberStatuses: Record<string, JobStatus>;
  bucket?: string;
  stage?: string;
  eligibility?: string;
  fitScore?: number | null;
  sheetTag?: string;
  postedDeadlineRaw?: string;
  actionNote?: string;
  sheetStatus?: string;
  addedOn?: string | null;
  externalKey?: string | null;
  sourceTab?: string | null;
  isArchivedInSheet?: boolean;
}

export interface OfferCelebrationNotice {
  id: string;
  jobId: string;
  actorId: string;
  memberName: string;
  company: string;
  title: string;
  createdAt: string;
}

export interface DeadlineClassification {
  urgency: DeadlineUrgency;
  label: string;
  detailLabel: string;
  diffMs: number | null;
  dayOffset: number | null;
  isExpired: boolean;
}

export interface RadarDotItem {
  jobId: string;
  company: string;
  title: string;
  deadlineAt: string;
  urgency: Exclude<DeadlineUrgency, 'later' | 'none'>;
  label: string;
  detailLabel: string;
  dayOffset: number;
}

export interface DeadlineRadarDayBucket {
  dayOffset: number;
  label: string;
  dateKey: string;
  items: RadarDotItem[];
}

export interface DeadlineRadarData {
  expiredItems: RadarDotItem[];
  days: DeadlineRadarDayBucket[];
  urgentCount: number;
  warningCount: number;
  upcomingCount: number;
  expiredCount: number;
  totalInWindow: number;
}

export interface DuplicateJobCandidate {
  url?: string | null;
  company: string;
  title: string;
  excludeJobId?: string;
}

export interface DuplicateJobMatch<T extends Pick<Job, 'id' | 'company' | 'title' | 'normalized_url' | 'url'>> {
  job: T;
  matchReason: 'url' | 'company_title' | 'both';
}

export function getUtcDayStartMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function classifyDeadline(
  deadlineAt: string | null | undefined,
  now: Date = new Date(),
): DeadlineClassification {
  if (!deadlineAt) {
    return {
      urgency: 'none',
      label: 'Rolling',
      detailLabel: 'No deadline',
      diffMs: null,
      dayOffset: null,
      isExpired: false,
    };
  }

  const deadlineMs = Date.parse(deadlineAt);
  if (Number.isNaN(deadlineMs)) {
    return {
      urgency: 'none',
      label: 'Rolling',
      detailLabel: 'No deadline',
      diffMs: null,
      dayOffset: null,
      isExpired: false,
    };
  }

  const nowMs = now.getTime();
  const diffMs = deadlineMs - nowMs;
  const deadlineDate = new Date(deadlineMs);
  const dayOffset = Math.round(
    (getUtcDayStartMs(deadlineDate) - getUtcDayStartMs(now)) / DAY_MS,
  );

  if (diffMs < 0) {
    const absHours = Math.max(1, Math.floor(Math.abs(diffMs) / (60 * 60 * 1000)));
    const absDays = Math.floor(absHours / 24);
    const agoText = absDays >= 1 ? `${absDays}d ago` : `${absHours}h ago`;
    return {
      urgency: 'expired',
      label: 'Expired',
      detailLabel: `Expired (${agoText})`,
      diffMs,
      dayOffset,
      isExpired: true,
    };
  }

  if (diffMs <= HOURS_48_MS) {
    const hoursLeft = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
    return {
      urgency: 'urgent',
      label: 'Due < 48h',
      detailLabel: `Due < 48h · ${hoursLeft}h left`,
      diffMs,
      dayOffset: Math.max(0, dayOffset),
      isExpired: false,
    };
  }

  if (diffMs <= DAYS_7_MS) {
    const daysLeft = Math.max(2, Math.ceil(diffMs / DAY_MS));
    return {
      urgency: 'warning',
      label: 'Due < 7d',
      detailLabel: `Due < 7d · ${daysLeft}d left`,
      diffMs,
      dayOffset: Math.max(0, dayOffset),
      isExpired: false,
    };
  }

  if (diffMs <= DAYS_14_MS) {
    const daysLeft = Math.max(7, Math.ceil(diffMs / DAY_MS));
    return {
      urgency: 'upcoming',
      label: `Due ${daysLeft}d`,
      detailLabel: `Due in ${daysLeft}d`,
      diffMs,
      dayOffset: Math.max(0, dayOffset),
      isExpired: false,
    };
  }

  const daysLeft = Math.ceil(diffMs / DAY_MS);
  return {
    urgency: 'later',
    label: `Due ${daysLeft}d`,
    detailLabel: `Due in ${daysLeft}d`,
    diffMs,
    dayOffset,
    isExpired: false,
  };
}

export function buildDeadlineRadarData(
  jobs: ReadonlyArray<Pick<JobBoardItem, 'id' | 'company' | 'title' | 'deadlineAt'>>,
  now: Date = new Date(),
): DeadlineRadarData {
  const todayStart = getUtcDayStartMs(now);
  const days: DeadlineRadarDayBucket[] = [];

  for (let offset = 0; offset <= 14; offset += 1) {
    const bucketDate = new Date(todayStart + offset * DAY_MS);
    days.push({
      dayOffset: offset,
      label: offset === 0 ? 'Today' : `D+${offset}`,
      dateKey: bucketDate.toISOString().slice(0, 10),
      items: [],
    });
  }

  const expiredItems: RadarDotItem[] = [];
  let urgentCount = 0;
  let warningCount = 0;
  let upcomingCount = 0;

  for (const job of jobs) {
    if (!job.deadlineAt) continue;
    const info = classifyDeadline(job.deadlineAt, now);
    if (info.urgency === 'none' || info.urgency === 'later') {
      continue;
    }

    if (info.urgency === 'expired') {
      expiredItems.push({
        jobId: job.id,
        company: job.company,
        title: job.title,
        deadlineAt: job.deadlineAt,
        urgency: 'expired',
        label: info.label,
        detailLabel: info.detailLabel,
        dayOffset: info.dayOffset ?? -1,
      });
      continue;
    }

    const clampedOffset = Math.min(14, Math.max(0, info.dayOffset ?? 0));
    const item: RadarDotItem = {
      jobId: job.id,
      company: job.company,
      title: job.title,
      deadlineAt: job.deadlineAt,
      urgency: info.urgency,
      label: info.label,
      detailLabel: info.detailLabel,
      dayOffset: clampedOffset,
    };

    const bucket = days[clampedOffset];
    if (bucket) {
      bucket.items.push(item);
    }

    if (info.urgency === 'urgent') urgentCount += 1;
    else if (info.urgency === 'warning') warningCount += 1;
    else if (info.urgency === 'upcoming') upcomingCount += 1;
  }

  // Sort items within each bucket by exact deadline ascending
  expiredItems.sort((a, b) => Date.parse(b.deadlineAt) - Date.parse(a.deadlineAt));
  for (const bucket of days) {
    bucket.items.sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
  }

  return {
    expiredItems,
    days,
    urgentCount,
    warningCount,
    upcomingCount,
    expiredCount: expiredItems.length,
    totalInWindow: urgentCount + warningCount + upcomingCount,
  };
}

export function detectDuplicateJobs<
  T extends Pick<Job, 'id' | 'company' | 'title' | 'normalized_url' | 'url'>,
>(existingJobs: ReadonlyArray<T>, candidate: DuplicateJobCandidate): DuplicateJobMatch<T>[] {
  const candidateNormUrl = candidate.url ? normalizeJobUrl(candidate.url) : null;
  const candidateCompany = candidate.company.trim().toLowerCase();
  const candidateTitle = candidate.title.trim().toLowerCase();
  const hasCompanyAndTitle = candidateCompany.length > 0 && candidateTitle.length > 0;

  const matches: DuplicateJobMatch<T>[] = [];

  for (const job of existingJobs) {
    if (candidate.excludeJobId && job.id === candidate.excludeJobId) {
      continue;
    }

    const existingNormUrl =
      job.normalized_url ?? (job.url ? normalizeJobUrl(job.url) : null);
    const urlMatches =
      Boolean(candidateNormUrl) &&
      Boolean(existingNormUrl) &&
      candidateNormUrl === existingNormUrl;

    const existingCompany = job.company.trim().toLowerCase();
    const existingTitle = job.title.trim().toLowerCase();
    const companyTitleMatches =
      hasCompanyAndTitle &&
      existingCompany === candidateCompany &&
      existingTitle === candidateTitle;

    if (urlMatches && companyTitleMatches) {
      matches.push({ job, matchReason: 'both' });
    } else if (urlMatches) {
      matches.push({ job, matchReason: 'url' });
    } else if (companyTitleMatches) {
      matches.push({ job, matchReason: 'company_title' });
    }
  }

  return matches;
}

const STATUS_SORT_WEIGHT: Record<JobStatus, number> = {
  Offer: 0,
  Interview: 1,
  OA: 2,
  Applied: 3,
  'Not Applied': 4,
  Rejected: 5,
};

function getDeadlineSortKey(deadlineAt: string | null, nowMs: number): number {
  if (!deadlineAt) return Number.MAX_SAFE_INTEGER - 1;
  const ms = Date.parse(deadlineAt);
  if (Number.isNaN(ms)) return Number.MAX_SAFE_INTEGER - 1;
  // Active upcoming deadlines sort earliest first; expired sort after active or at the end
  if (ms < nowMs) {
    return Number.MAX_SAFE_INTEGER;
  }
  return ms;
}

export function sortPinnedPriorities(
  jobs: ReadonlyArray<JobBoardItem>,
  now: Date = new Date(),
): JobBoardItem[] {
  const nowMs = now.getTime();
  return [...jobs]
    .filter((j) => j.isPinned)
    .sort((a, b) => {
      const orderA = a.pinOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.pinOrder ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      if (b.upvotesCount !== a.upvotesCount) return b.upvotesCount - a.upvotesCount;
      return getDeadlineSortKey(a.deadlineAt, nowMs) - getDeadlineSortKey(b.deadlineAt, nowMs);
    });
}

export interface JobFilterOptions {
  search?: string;
  workMode?: 'ALL' | WorkMode;
  tag?: 'ALL' | string;
  myStatus?: 'ALL' | JobStatus;
  sourceTab?: 'ALL' | string;
  bucket?: 'ALL' | string;
  track?: 'ALL' | string;
  minFitScore?: number | null;
  sortBy?: JobSortOption;
  now?: Date;
}

export function filterAndSortJobs(
  jobs: ReadonlyArray<JobBoardItem>,
  options: JobFilterOptions = {},
): JobBoardItem[] {
  const {
    search = '',
    workMode = 'ALL',
    tag = 'ALL',
    myStatus = 'ALL',
    sourceTab = 'ALL',
    bucket = 'ALL',
    track = 'ALL',
    minFitScore = null,
    sortBy = 'pinned',
    now = new Date(),
  } = options;

  const q = search.trim().toLowerCase();
  const normalizedTag = tag === 'ALL' ? null : tag.toLowerCase();
  const normalizedSourceTab = sourceTab === 'ALL' ? null : sourceTab.trim().toLowerCase();
  const normalizedBucket = bucket === 'ALL' ? null : bucket.trim().toLowerCase();
  const normalizedTrack = track === 'ALL' ? null : track.trim().toLowerCase();

  const filtered = jobs.filter((job) => {
    if (workMode !== 'ALL' && job.workMode !== workMode) {
      return false;
    }
    if (myStatus !== 'ALL' && job.myStatus !== myStatus) {
      return false;
    }
    if (normalizedTag && !job.tags.some((t) => t.toLowerCase() === normalizedTag)) {
      return false;
    }
    if (normalizedSourceTab && (job.sourceTab ?? '').trim().toLowerCase() !== normalizedSourceTab) {
      return false;
    }
    if (normalizedBucket && (job.bucket ?? '').trim().toLowerCase() !== normalizedBucket) {
      return false;
    }
    if (normalizedTrack) {
      const sheetTagMatches = (job.sheetTag ?? '').trim().toLowerCase() === normalizedTrack;
      const tagMatches = job.tags.some((t) => t.trim().toLowerCase() === normalizedTrack);
      if (!sheetTagMatches && !tagMatches) {
        return false;
      }
    }
    if (typeof minFitScore === 'number' && Number.isFinite(minFitScore)) {
      if (typeof job.fitScore !== 'number' || !Number.isFinite(job.fitScore) || job.fitScore < minFitScore) {
        return false;
      }
    }
    if (q) {
      const haystack = [
        job.company,
        job.title,
        job.location,
        job.compensation ?? '',
        job.notes,
        job.bucket ?? '',
        job.stage ?? '',
        job.eligibility ?? '',
        job.actionNote ?? '',
        job.sheetTag ?? '',
        job.sourceTab ?? '',
        ...job.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });

  const nowMs = now.getTime();

  return filtered.sort((a, b) => {
    switch (sortBy) {
      case 'pinned': {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        if (a.isPinned && b.isPinned) {
          const orderA = a.pinOrder ?? Number.MAX_SAFE_INTEGER;
          const orderB = b.pinOrder ?? Number.MAX_SAFE_INTEGER;
          if (orderA !== orderB) return orderA - orderB;
        }
        if (b.upvotesCount !== a.upvotesCount) return b.upvotesCount - a.upvotesCount;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      }
      case 'deadline': {
        const keyA = getDeadlineSortKey(a.deadlineAt, nowMs);
        const keyB = getDeadlineSortKey(b.deadlineAt, nowMs);
        if (keyA !== keyB) return keyA - keyB;
        return b.upvotesCount - a.upvotesCount;
      }
      case 'upvotes': {
        if (b.upvotesCount !== a.upvotesCount) return b.upvotesCount - a.upvotesCount;
        return getDeadlineSortKey(a.deadlineAt, nowMs) - getDeadlineSortKey(b.deadlineAt, nowMs);
      }
      case 'company': {
        const compCmp = a.company.localeCompare(b.company, undefined, { sensitivity: 'base' });
        if (compCmp !== 0) return compCmp;
        return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      }
      case 'my_status': {
        const wA = STATUS_SORT_WEIGHT[a.myStatus];
        const wB = STATUS_SORT_WEIGHT[b.myStatus];
        if (wA !== wB) return wA - wB;
        return a.company.localeCompare(b.company, undefined, { sensitivity: 'base' });
      }
      default:
        return 0;
    }
  });
}
