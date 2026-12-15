import { MarkEntry, Student } from '../types';
import { normalizeClassKey } from './classAccess';
import { calculateGradeForClass, GenericGradeResult } from './jhsGrading';
import { getMarksForStudent } from './markMatching';

export interface ClassLeaderboardEntry {
  student: Student;
  totalRawScore: number;
  maxPossibleScore: number;
  averageScore: number;
  subjectsCount: number;
  scoredSubjectsCount: number;
  rank: number | null;
  ordinalRank: string;
  gradeResult: GenericGradeResult | null;
  marks: MarkEntry[];
}

export interface StudentClassRankSummary {
  student: Student;
  className: string;
  totalRawScore: number;
  maxPossibleScore: number;
  averageScore: number;
  subjectsCount: number;
  rank: number | null;
  ordinalRank: string;
  classSize: number;
  assessedCount: number;
  positionLabel: string;
  shortPositionLabel: string;
  highestClassRawScore: number;
  lowestClassRawScore: number;
  classAverageRawScore: number;
  gradeResult: GenericGradeResult | null;
  leaderboard: ClassLeaderboardEntry[];
}

export function formatOrdinalPosition(pos: number): string {
  if (!Number.isFinite(pos) || pos <= 0) return '—';
  const mod100 = pos % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${pos}th`;
  switch (pos % 10) {
    case 1:
      return `${pos}st`;
    case 2:
      return `${pos}nd`;
    case 3:
      return `${pos}rd`;
    default:
      return `${pos}th`;
  }
}

export function computeStudentRawScoreMetrics(studentMarks: MarkEntry[]): {
  totalRawScore: number;
  maxPossibleScore: number;
  averageScore: number;
  subjectsCount: number;
  scoredSubjectsCount: number;
} {
  if (!Array.isArray(studentMarks) || studentMarks.length === 0) {
    return {
      totalRawScore: 0,
      maxPossibleScore: 0,
      averageScore: 0,
      subjectsCount: 0,
      scoredSubjectsCount: 0
    };
  }

  let rawSum = 0;
  let maxSum = 0;
  let scoredCount = 0;

  for (const m of studentMarks) {
    const isNonNumeric = m.specialStatus === 'IC' || m.specialStatus === 'Audit';
    const maxMarks = typeof m.maxMarks === 'number' && m.maxMarks > 0 ? m.maxMarks : 100;
    if (!isNonNumeric) {
      const score = Number(m.totalScore ?? m.score ?? 0);
      if (Number.isFinite(score)) {
        rawSum += score;
        maxSum += maxMarks;
        scoredCount += 1;
      }
    }
  }

  const totalRawScore = Math.round(rawSum * 10) / 10;
  const maxPossibleScore = Math.round(maxSum * 10) / 10;
  const averageScore =
    scoredCount > 0 ? Math.round((totalRawScore / scoredCount) * 10) / 10 : 0;

  return {
    totalRawScore,
    maxPossibleScore,
    averageScore,
    subjectsCount: studentMarks.length,
    scoredSubjectsCount: scoredCount
  };
}

export function isSameLogicalClass(classA?: string | null, classB?: string | null): boolean {
  const keyA = normalizeClassKey(classA);
  const keyB = normalizeClassKey(classB);
  if (keyA && keyB) return keyA === keyB;
  return (classA || '').trim().toLowerCase() === (classB || '').trim().toLowerCase();
}

/**
 * Adds up all subject raw scores per student inside the given class and compares
 * every classmate strictly within that same class to assign class positions (1st, 2nd, 3rd...).
 * Ties in total raw score share the same rank using standard competition ranking (1, 2, 2, 4).
 */
export function getClassRawScoreLeaderboard(
  className: string,
  allStudents: Student[] = [],
  allMarks: MarkEntry[] = [],
  options?: { examId?: string; term?: string }
): ClassLeaderboardEntry[] {
  const classmates = (allStudents || []).filter((s) => isSameLogicalClass(s.className, className));
  if (classmates.length === 0) return [];

  const entries: ClassLeaderboardEntry[] = classmates.map((student) => {
    const studentMarks = getMarksForStudent(student, allMarks, {
      examId: options?.examId,
      term: options?.term,
      deduplicateBySubject: true
    });
    const metrics = computeStudentRawScoreMetrics(studentMarks);
    const gradeResult =
      metrics.scoredSubjectsCount > 0
        ? calculateGradeForClass(metrics.averageScore, student.className)
        : null;

    return {
      student,
      totalRawScore: metrics.totalRawScore,
      maxPossibleScore: metrics.maxPossibleScore,
      averageScore: metrics.averageScore,
      subjectsCount: metrics.subjectsCount,
      scoredSubjectsCount: metrics.scoredSubjectsCount,
      rank: null,
      ordinalRank: '—',
      gradeResult,
      marks: studentMarks
    };
  });

  // Sort: assessed students first by totalRawScore DESC, then averageScore DESC, then name ASC
  entries.sort((a, b) => {
    const aAssessed = a.scoredSubjectsCount > 0 ? 1 : 0;
    const bAssessed = b.scoredSubjectsCount > 0 ? 1 : 0;
    if (aAssessed !== bAssessed) return bAssessed - aAssessed;
    if (b.totalRawScore !== a.totalRawScore) return b.totalRawScore - a.totalRawScore;
    if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
    return `${a.student.firstName} ${a.student.lastName}`.localeCompare(
      `${b.student.firstName} ${b.student.lastName}`
    );
  });

  // Assign competition ranks (ties on totalRawScore share position; next rank skips tied count)
  let currentRank = 0;
  let previousScore: number | null = null;
  let assessedIndex = 0;

  entries.forEach((entry) => {
    if (entry.scoredSubjectsCount === 0) {
      entry.rank = null;
      entry.ordinalRank = '—';
      return;
    }
    assessedIndex += 1;
    if (previousScore === null || entry.totalRawScore < previousScore) {
      currentRank = assessedIndex;
      previousScore = entry.totalRawScore;
    }
    entry.rank = currentRank;
    entry.ordinalRank = formatOrdinalPosition(currentRank);
  });

  return entries;
}

/**
 * Computes cumulative raw score and class position for a single student
 * strictly compared against classmates in their exact same class.
 */
export function calculateStudentClassRanking(
  student: Student | null | undefined,
  allStudents: Student[] = [],
  allMarks: MarkEntry[] = [],
  options?: { examId?: string; term?: string }
): StudentClassRankSummary {
  const safeStudent: Student = student || {
    id: 'unknown',
    admissionNo: '',
    firstName: 'Student',
    lastName: '',
    gender: 'Male',
    dateOfBirth: '',
    classId: '',
    className: '',
    section: 'A',
    rollNo: '',
    guardianName: '',
    guardianEmail: '',
    guardianPhone: '',
    address: '',
    status: 'Active',
    photoUrl: '',
    balanceDue: 0,
    joinedDate: ''
  };

  const leaderboard = safeStudent.className
    ? getClassRawScoreLeaderboard(safeStudent.className, allStudents, allMarks, options)
    : [];

  const assessedEntries = leaderboard.filter((e) => e.scoredSubjectsCount > 0);
  const assessedCount = assessedEntries.length;
  const classSize = leaderboard.length;

  const highestClassRawScore =
    assessedEntries.length > 0
      ? Math.max(...assessedEntries.map((e) => e.totalRawScore))
      : 0;
  const lowestClassRawScore =
    assessedEntries.length > 0
      ? Math.min(...assessedEntries.map((e) => e.totalRawScore))
      : 0;
  const classAverageRawScore =
    assessedEntries.length > 0
      ? Math.round(
          (assessedEntries.reduce((acc, e) => acc + e.totalRawScore, 0) /
            assessedEntries.length) *
            10
        ) / 10
      : 0;

  const found = leaderboard.find(
    (e) =>
      e.student.id === safeStudent.id ||
      (safeStudent.admissionNo &&
        e.student.admissionNo &&
        e.student.admissionNo.toLowerCase() === safeStudent.admissionNo.toLowerCase())
  );

  if (found) {
    const totalInDenominator = classSize || assessedCount;
    const positionLabel =
      found.rank !== null
        ? `${found.ordinalRank} out of ${totalInDenominator}`
        : 'Pending Marks';
    const shortPositionLabel =
      found.rank !== null ? `${found.ordinalRank} / ${totalInDenominator}` : '—';

    return {
      student: safeStudent,
      className: safeStudent.className,
      totalRawScore: found.totalRawScore,
      maxPossibleScore: found.maxPossibleScore,
      averageScore: found.averageScore,
      subjectsCount: found.subjectsCount,
      rank: found.rank,
      ordinalRank: found.ordinalRank,
      classSize,
      assessedCount,
      positionLabel,
      shortPositionLabel,
      highestClassRawScore,
      lowestClassRawScore,
      classAverageRawScore,
      gradeResult: found.gradeResult,
      leaderboard
    };
  }

  // Fallback if student isn't in allStudents array
  const ownMarks = getMarksForStudent(safeStudent, allMarks, {
    examId: options?.examId,
    term: options?.term,
    deduplicateBySubject: true
  });
  const ownMetrics = computeStudentRawScoreMetrics(ownMarks);
  const ownGrade =
    ownMetrics.scoredSubjectsCount > 0
      ? calculateGradeForClass(ownMetrics.averageScore, safeStudent.className)
      : null;

  return {
    student: safeStudent,
    className: safeStudent.className,
    totalRawScore: ownMetrics.totalRawScore,
    maxPossibleScore: ownMetrics.maxPossibleScore,
    averageScore: ownMetrics.averageScore,
    subjectsCount: ownMetrics.subjectsCount,
    rank: null,
    ordinalRank: '—',
    classSize,
    assessedCount,
    positionLabel: ownMetrics.scoredSubjectsCount > 0 ? 'Unranked' : 'Pending Marks',
    shortPositionLabel: '—',
    highestClassRawScore,
    lowestClassRawScore,
    classAverageRawScore,
    gradeResult: ownGrade,
    leaderboard
  };
}
