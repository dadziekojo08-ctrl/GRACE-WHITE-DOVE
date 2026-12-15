import { ClassRoom, StudentReportAppraisal } from '../types';
import { normalizeClassKey } from './classAccess';

export const SCHOOL_TERMS: { value: 'Term 1' | 'Term 2' | 'Term 3'; label: string }[] = [
  { value: 'Term 1', label: '1st Term' },
  { value: 'Term 2', label: '2nd Term' },
  { value: 'Term 3', label: '3rd Term' }
];

export function normalizeTermName(term?: string | null): 'Term 1' | 'Term 2' | 'Term 3' {
  const t = (term || '').trim().toLowerCase();
  if (t.includes('2') || t.includes('second') || t.includes('2nd')) return 'Term 2';
  if (t.includes('3') || t.includes('third') || t.includes('3rd')) return 'Term 3';
  return 'Term 1';
}

export function formatTermLabel(term?: string | null): '1st Term' | '2nd Term' | '3rd Term' {
  const norm = normalizeTermName(term);
  if (norm === 'Term 2') return '2nd Term';
  if (norm === 'Term 3') return '3rd Term';
  return '1st Term';
}

export function isThirdTerm(term?: string | null): boolean {
  return normalizeTermName(term) === 'Term 3';
}

export function sanitizeTermKeyPart(value: string): string {
  return (value || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'default';
}

export function buildDeterministicAppraisalId(
  academicYear: string,
  term: string,
  studentId: string
): string {
  const yr = sanitizeTermKeyPart(academicYear || '2026-2027');
  const tm = sanitizeTermKeyPart(normalizeTermName(term));
  const st = sanitizeTermKeyPart(studentId || 'student');
  return `apr-${yr}-${tm}-${st}`;
}

const ORDERED_CLASS_PROGRESSION = [
  'Creche',
  'Nursery 1',
  'Nursery 2',
  'Kindergarten 1 (KG 1)',
  'Kindergarten 2 (KG 2)',
  'Primary 1 (Grade 1)',
  'Primary 2 (Grade 2)',
  'Primary 3 (Grade 3)',
  'Primary 4 (Grade 4)',
  'Primary 5 (Grade 5)',
  'Primary 6 (Grade 6)',
  'JHS 1 (Grade 7)',
  'JHS 2 (Grade 8)',
  'JHS 3 (Grade 9)'
];

export function getPromotionTargetOptions(classes: ClassRoom[] = []): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  ORDERED_CLASS_PROGRESSION.forEach((clsName) => {
    const matched = classes.find((c) => normalizeClassKey(c.name) === normalizeClassKey(clsName));
    const finalName = matched?.name || clsName;
    const key = normalizeClassKey(finalName) || finalName.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(finalName);
    }
  });

  classes.forEach((c) => {
    const key = normalizeClassKey(c.name) || c.name.toLowerCase();
    if (c.name && !seen.has(key)) {
      seen.add(key);
      ordered.push(c.name);
    }
  });

  ordered.push('Graduated (Alumni)');
  return ordered;
}

export function getNextPromotionClass(
  currentClassName?: string,
  classes: ClassRoom[] = []
): string {
  const currentKey = normalizeClassKey(currentClassName);
  const idx = ORDERED_CLASS_PROGRESSION.findIndex(
    (name) => normalizeClassKey(name) === currentKey
  );

  if (idx === -1) {
    return ORDERED_CLASS_PROGRESSION[0];
  }
  if (idx === ORDERED_CLASS_PROGRESSION.length - 1) {
    return 'Graduated (Alumni)';
  }

  const nextDefault = ORDERED_CLASS_PROGRESSION[idx + 1];
  const matched = classes.find((c) => normalizeClassKey(c.name) === normalizeClassKey(nextDefault));
  return matched?.name || nextDefault;
}

export function getHeadOfSchoolEndorsementRemark(
  term?: string | null,
  appraisal?: StudentReportAppraisal | null,
  studentClassName?: string
): string {
  if (appraisal?.headOfSchoolRemark && appraisal.headOfSchoolRemark.trim()) {
    return appraisal.headOfSchoolRemark.trim();
  }

  const normalizedTerm = normalizeTermName(term);

  if (normalizedTerm === 'Term 1') {
    return 'Commended for active participation and steady academic effort during 1st Term. Grace White Dove School Complex remains committed to nurturing values-driven excellence.';
  }

  if (normalizedTerm === 'Term 2') {
    return 'Commended for continued academic progress in 2nd Term. Encouraged to maintain focus and diligence ahead of final terminal assessments.';
  }

  // 3rd Term: reflect promotion status accurately without falsely stating "Promoted" beforehand
  if (appraisal?.promotionStatus === 'Graduated') {
    return 'Congratulations on completing Basic Education at Grace White Dove School Complex. Graduated with commendation for academic distinction and exemplary conduct.';
  }

  if (appraisal?.promotionStatus === 'Promoted') {
    const dest = appraisal.promotedToClass ? ` to ${appraisal.promotedToClass}` : ' to next grade level';
    return `Promoted${dest} with commendation for excellence. Grace White Dove School Complex continues to nurture values-driven academic distinction.`;
  }

  if (appraisal?.promotionStatus === 'Retained') {
    return `Advised to repeat ${studentClassName || 'current class'} to consolidate core foundations for stronger academic success.`;
  }

  return '3rd Term assessment completed. Promotion decision is subject to final review by the Class Teacher and Head of School.';
}

export function findStudentReportAppraisal(
  studentId: string | undefined,
  admissionNo: string | undefined,
  term: string,
  academicYear: string,
  appraisals: StudentReportAppraisal[] = []
): StudentReportAppraisal | undefined {
  if (!studentId && !admissionNo) return undefined;
  const targetTerm = normalizeTermName(term);
  const stdIdLower = (studentId || '').trim().toLowerCase();
  const admLower = (admissionNo || '').trim().toLowerCase();

  const matches = appraisals.filter((a) => {
    const aTerm = normalizeTermName(a.term);
    if (aTerm !== targetTerm) return false;
    if (academicYear && a.academicYear && a.academicYear !== academicYear) return false;
    const aStdId = (a.studentId || '').trim().toLowerCase();
    const aAdm = (a.admissionNo || '').trim().toLowerCase();
    return (stdIdLower && aStdId === stdIdLower) || (admLower && (aAdm === admLower || aStdId === admLower));
  });

  if (matches.length === 0) return undefined;
  return [...matches].sort((a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || ''))[0];
}
