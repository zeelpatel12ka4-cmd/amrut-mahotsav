import { bigramSimilarity, normalizeNameForMatch } from './normalize.js';

export type DuplicateReviewStatus =
  | 'new'
  | 'possible_match'
  | 'needs_review'
  | 'confirmed_same_person'
  | 'different_person_shared_contact'
  | 'resolved';

export interface MatchSubject {
  fullName: string;
  mobileE164: string | null;
  schoolId: string | null;
  lastStudyYear: number | null;
  yearOfBirth: number | null;
}

export interface MatchCandidate extends MatchSubject {
  id: string;
  kind: 'event_registration' | 'alumni_master';
  registrationId?: string;
}

export interface ScoredDuplicate {
  candidateId: string;
  kind: 'event_registration' | 'alumni_master';
  registrationId?: string;
  score: number;
  status: 'possible_match' | 'needs_review';
  signals: {
    samePhone: boolean;
    nameSimilarity: number;
    exactName: boolean;
    sameSchool: boolean;
    studyYearDiff: number | null;
    sameBirthYear: boolean;
  };
}

/**
 * Multi-signal duplicate scorer (PRD §8.1 / TRD §7.1):
 *  - Shared family phone (+45) alone NEVER auto-blocks: flags `possible_match`.
 *  - High combined confidence (e.g., same phone + exact/very similar name + school/year >= 90)
 *    flags `needs_review` for human decision. Never auto-merges or silently deletes!
 */
export function scoreDuplicateCandidate(subject: MatchSubject, candidate: MatchCandidate): ScoredDuplicate | null {
  const samePhone = Boolean(subject.mobileE164 && candidate.mobileE164 && subject.mobileE164 === candidate.mobileE164);
  const normA = normalizeNameForMatch(subject.fullName);
  const normB = normalizeNameForMatch(candidate.fullName);
  const exactName = Boolean(normA && normB && normA === normB);
  const nameSimilarity = exactName ? 1 : bigramSimilarity(normA, normB);
  const sameSchool = Boolean(subject.schoolId && candidate.schoolId && subject.schoolId === candidate.schoolId);
  const studyYearDiff =
    subject.lastStudyYear && candidate.lastStudyYear
      ? Math.abs(subject.lastStudyYear - candidate.lastStudyYear)
      : null;
  const sameBirthYear = Boolean(subject.yearOfBirth && candidate.yearOfBirth && subject.yearOfBirth === candidate.yearOfBirth);

  let score = 0;
  if (samePhone) score += 45;
  if (exactName) score += 45;
  else if (nameSimilarity >= 0.78) score += 35;
  else if (nameSimilarity >= 0.62) score += 20;
  if (sameSchool) score += 15;
  if (studyYearDiff === 0) score += 15;
  else if (studyYearDiff === 1) score += 8;
  if (sameBirthYear) score += 10;

  score = Math.min(100, score);
  if (score < 45) return null;

  const status: 'possible_match' | 'needs_review' =
    candidate.kind === 'event_registration' && score >= 90 ? 'needs_review' : 'possible_match';

  return {
    candidateId: candidate.id,
    kind: candidate.kind,
    registrationId: candidate.registrationId,
    score,
    status,
    signals: {
      samePhone,
      nameSimilarity: Number(nameSimilarity.toFixed(3)),
      exactName,
      sameSchool,
      studyYearDiff,
      sameBirthYear,
    },
  };
}

export function deriveOverallDuplicateStatus(matches: ScoredDuplicate[]): DuplicateReviewStatus {
  const regMatches = matches.filter((m) => m.kind === 'event_registration');
  if (regMatches.some((m) => m.status === 'needs_review')) return 'needs_review';
  if (regMatches.length > 0) return 'possible_match';
  return 'new';
}

/**
 * Deduplicate candidate rows retrieved across multiple queries (e.g. phone match +
 * school/year match for people using DIFFERENT mobile numbers!) and score all uniquely.
 */
export function mergeAndScoreCandidates(
  subject: MatchSubject,
  candidateGroups: MatchCandidate[][],
): ScoredDuplicate[] {
  const seen = new Set<string>();
  const scored: ScoredDuplicate[] = [];
  for (const group of candidateGroups) {
    for (const cand of group) {
      const key = `${cand.kind}:${cand.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const s = scoreDuplicateCandidate(subject, cand);
      if (s) scored.push(s);
    }
  }
  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Returns true when registration submission MUST pause with 409 POSSIBLE_DUPLICATE_FOUND
 * unless the user/volunteer explicitly confirms `confirmDistinctFromDuplicate: true`.
 * Catches:
 *  - Any active event_registration sharing the normalized mobile (even when Gujarati vs English
 *    spelling lowers nameSimilarity, school is "Other", or passing year is blank!)
 *  - Any high-confidence `needs_review` match across event_registrations.
 */
export function shouldPromptDuplicateConfirmation(
  scored: ScoredDuplicate[],
  existingPhoneMatchesCount: number,
  confirmDistinctFromDuplicate: boolean,
): boolean {
  if (confirmDistinctFromDuplicate) return false;
  if (existingPhoneMatchesCount > 0) return true;
  return scored.some((s) => s.kind === 'event_registration' && s.status === 'needs_review');
}
