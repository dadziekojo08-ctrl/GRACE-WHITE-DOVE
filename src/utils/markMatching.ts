import { AuthUser, MarkEntry, Student } from '../types';
import { normalizeClassKey } from './classAccess';
import { normalizeTermName } from './termHelpers';

export function sanitizeFirestoreIdPart(value: string): string {
  return (value || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'default';
}

/**
 * Generates a collision-free deterministic document ID for a student's mark entry
 * scoped by term, exam, student ID, and subject.
 * Preserves legacy `mrk-{exam}-{student}-{subject}` format for Term 1 for full backward compatibility.
 */
export function buildDeterministicMarkId(
  examId: string,
  studentId: string,
  subject: string,
  term?: string
): string {
  const ex = sanitizeFirestoreIdPart(examId || 'term-exam-01');
  const st = sanitizeFirestoreIdPart(studentId || 'student');
  const sb = sanitizeFirestoreIdPart(subject || 'subject');
  const normTerm = term ? normalizeTermName(term) : 'Term 1';
  if (normTerm === 'Term 1') {
    return `mrk-${ex}-${st}-${sb}`;
  }
  const tm = sanitizeFirestoreIdPart(normTerm);
  return `mrk-${tm}-${ex}-${st}-${sb}`;
}

export function normalizePhoneDigits(phone?: string): string {
  return (phone || '').replace(/[^0-9]/g, '');
}

export function phonesMatch(a?: string, b?: string): boolean {
  const da = normalizePhoneDigits(a);
  const db = normalizePhoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 7 && db.length >= 7) {
    return da.endsWith(db) || db.endsWith(da) || da.slice(-9) === db.slice(-9);
  }
  return false;
}

/**
 * Resolves all enrolled Student records belonging to the logged-in Parent/Guardian.
 * Matches via direct studentId, admissionNo, guardianEmail, or guardianPhone digits.
 */
export function getParentWards(currentUser: AuthUser | null, students: Student[]): Student[] {
  if (!students || students.length === 0) return [];
  if (!currentUser) return [];

  // Admin / Super Admin previewing Parent Portal gets access to pick any student
  if (currentUser.role !== 'Parent') {
    return students;
  }

  const userAdmOrId = (currentUser.studentId || currentUser.username || '').trim().toLowerCase();
  const userEmail = (currentUser.email || '').trim().toLowerCase();
  const userPhone = currentUser.phone || '';

  const matched = students.filter((s) => {
    const sId = (s.id || '').trim().toLowerCase();
    const sAdm = (s.admissionNo || '').trim().toLowerCase();
    const sEmail = (s.guardianEmail || '').trim().toLowerCase();

    if (userAdmOrId && (sId === userAdmOrId || (sAdm && sAdm === userAdmOrId))) {
      return true;
    }
    if (userEmail && !userEmail.endsWith('@educore.edu.gh') && sEmail && sEmail === userEmail) {
      return true;
    }
    if (userEmail && sEmail && sEmail === userEmail) {
      return true;
    }
    if (userPhone && phonesMatch(userPhone, s.guardianPhone)) {
      return true;
    }
    return false;
  });

  if (matched.length > 0) {
    // Put exact studentId/admissionNo match first
    return [...matched].sort((a, b) => {
      const aExact =
        a.id === currentUser.studentId ||
        (a.admissionNo && a.admissionNo.toLowerCase() === (currentUser.studentId || '').toLowerCase())
          ? 0
          : 1;
      const bExact =
        b.id === currentUser.studentId ||
        (b.admissionNo && b.admissionNo.toLowerCase() === (currentUser.studentId || '').toLowerCase())
          ? 0
          : 1;
      return aExact - bExact;
    });
  }

  return [];
}

/**
 * Matches all teacher-entered MarkEntry records belonging to a specific student.
 * Handles matching by student.id, admissionNo, and safe studentName + className fallback.
 */
export function getMarksForStudent(
  student: Student | null | undefined,
  allMarks: MarkEntry[] = [],
  options?: {
    examId?: string;
    term?: string;
    deduplicateBySubject?: boolean;
  }
): MarkEntry[] {
  if (!student || !Array.isArray(allMarks) || allMarks.length === 0) return [];

  const stdId = (student.id || '').trim().toLowerCase();
  const stdAdm = (student.admissionNo || '').trim().toLowerCase();
  const stdFullName = `${student.firstName || ''} ${student.lastName || ''}`.trim().toLowerCase();
  const stdClassKey = normalizeClassKey(student.className || '');

  let matched = allMarks.filter((m) => {
    if (!m) return false;
    const mStdId = (m.studentId || '').trim().toLowerCase();
    const mAdm = (m.admissionNo || '').trim().toLowerCase();
    const mName = (m.studentName || '').trim().toLowerCase();
    const mClassKey = normalizeClassKey(m.className || '');

    if (stdId && mStdId === stdId) return true;
    if (stdAdm && (mStdId === stdAdm || mAdm === stdAdm)) return true;

    if (stdFullName && mName === stdFullName) {
      if (!mClassKey || !stdClassKey || mClassKey === stdClassKey) {
        return true;
      }
    }
    return false;
  });

  if (options?.examId && options.examId !== 'all') {
    const targetExam = options.examId.trim().toLowerCase();
    matched = matched.filter((m) => !m.examId || m.examId.trim().toLowerCase() === targetExam);
  }

  if (options?.term && options.term.toLowerCase() !== 'all') {
    const targetTerm = normalizeTermName(options.term);
    matched = matched.filter((m) => normalizeTermName(m.term || 'Term 1') === targetTerm);
  }

  const deduplicate = options?.deduplicateBySubject ?? true;
  if (!deduplicate) {
    return matched;
  }

  // Deduplicate keeping the latest entry per subject (or exam+subject when examId === 'all' is not consolidating)
  const bySubject = new Map<string, MarkEntry>();
  matched.forEach((m) => {
    const subjKey = (m.subject || m.subjectName || '').trim().toLowerCase();
    if (!subjKey) return;
    const existing = bySubject.get(subjKey);
    if (!existing) {
      bySubject.set(subjKey, m);
    } else {
      const existingTime = existing.recordedAt ? Date.parse(existing.recordedAt) : 0;
      const incomingTime = m.recordedAt ? Date.parse(m.recordedAt) : 0;
      if (incomingTime >= existingTime) {
        bySubject.set(subjKey, m);
      }
    }
  });

  return Array.from(bySubject.values());
}
