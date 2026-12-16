import React, { useState } from 'react';
import { useSchool } from '../../context/SchoolContext';
import { SchoolLogo } from '../common/SchoolLogo';
import { printReportSheet } from '../../utils/printUtils';
import { Exam, ExamSchedule, MarkEntry, Student } from '../../types';
import { AcademicProgressChart } from '../academic/AcademicProgressChart';
import {
  Award,
  Calendar,
  Edit,
  Printer,
  CheckCircle,
  BarChart,
  GraduationCap,
  Info,
  ChevronDown,
  ChevronUp,
  BookOpen,
  HelpCircle,
  Sparkles,
  Layers,
  TrendingUp,
  FileText,
  Lock,
  Shield,
  Trash2,
  Trophy,
  Users
} from 'lucide-react';
import {
  JHS_GRADING_SCHEME,
  LOWER_PRIMARY_GRADING_SCHEME,
  OTHER_GRADES_INFO,
  calculateJHSGrade,
  calculateLowerPrimaryGrade,
  calculateGradeForClass,
  calculateJHSGPA,
  isLowerPrimaryOrPreschool
} from '../../utils/jhsGrading';
import {
  getAllowedClassesForTeacher,
  canTeacherAccessClass,
  isJHSTeacher,
  filterStudentsForTeacherScope,
  normalizeClassKey
} from '../../utils/classAccess';
import { getMarksForStudent } from '../../utils/markMatching';
import {
  calculateStudentClassRanking,
  getClassRawScoreLeaderboard
} from '../../utils/classRanking';
import {
  SCHOOL_TERMS,
  formatTermLabel,
  normalizeTermName,
  isThirdTerm,
  getPromotionTargetOptions,
  getNextPromotionClass,
  getHeadOfSchoolEndorsementRemark,
  findStudentReportAppraisal
} from '../../utils/termHelpers';

export const ExamManagement: React.FC = () => {
  const {
    exams,
    addExam,
    deleteExam,
    examSchedules,
    marks,
    bulkRecordMarks,
    students,
    academicYear,
    currentTerm,
    setCurrentTerm,
    currentUser,
    activeRole,
    classes,
    reportAppraisals,
    saveReportAppraisal,
    promoteStudentsManual
  } = useSchool();

  const isSuperAdmin = activeRole === 'Super Admin' || currentUser?.role === 'Super Admin' || currentUser?.isSuperAdmin;
  const isAdmin = isSuperAdmin || activeRole === 'Admin' || currentUser?.role === 'Admin';
  const isTeacher = !isAdmin && (activeRole === 'Teacher' || currentUser?.role === 'Teacher');

  // Allowed classes computed strictly based on teacher scope:
  // Primary/Creche teachers: only their assigned class!
  // JHS teachers: JHS 1, JHS 2, JHS 3!
  // Admin: all classes.
  const allowedClasses = React.useMemo(() => {
    return getAllowedClassesForTeacher(currentUser, classes, isAdmin);
  }, [currentUser, classes, isAdmin]);

  const isJHS = React.useMemo(() => isJHSTeacher(currentUser), [currentUser]);

  const [activeTab, setActiveTab] = useState<'marks-entry' | 'class-ranking' | 'schedules' | 'report-card' | 'grading-scheme'>('marks-entry');
  const [selectedExam, setSelectedExam] = useState<string>(exams[0]?.id || 'term-exam-01');
  const [rankingClassFilter, setRankingClassFilter] = useState<string>(() => {
    if (isTeacher && !isJHS && allowedClasses.length > 0) {
      return allowedClasses[0].name;
    }
    return 'All';
  });
  const [rankingExamFilter, setRankingExamFilter] = useState<string>('all');

  // Default selected class to first allowed class
  const [selectedClass, setSelectedClass] = useState<string>(() => {
    if (allowedClasses.length > 0) return allowedClasses[0].name;
    return 'Primary 1 (Grade 1)';
  });

  // Ensure selected class is always within allowed classes for teachers
  React.useEffect(() => {
    if (allowedClasses.length > 0) {
      const isAllowed = allowedClasses.some(
        (c) => normalizeClassKey(c.name) === normalizeClassKey(selectedClass)
      );
      if (!isAllowed) {
        setSelectedClass(allowedClasses[0].name);
      }
    }
  }, [allowedClasses, selectedClass]);

  const [selectedSubject, setSelectedSubject] = useState<string>('Mathematics');
  const [showSchemeReference, setShowSchemeReference] = useState<boolean>(true);
  const [activeSchemeTab, setActiveSchemeTab] = useState<'lower-primary' | 'jhs-upper'>('lower-primary');

  // Report Card State
  const [reportClassFilter, setReportClassFilter] = useState<string>(() => {
    if (isTeacher && allowedClasses.length > 0) {
      return allowedClasses[0].name;
    }
    return 'All';
  });

  // Keep reportClassFilter in sync if teacher allowedClasses change
  React.useEffect(() => {
    if (isTeacher && allowedClasses.length > 0) {
      const isAllowed = allowedClasses.some(
        (c) => normalizeClassKey(c.name) === normalizeClassKey(reportClassFilter)
      );
      if (!isAllowed) {
        setReportClassFilter(allowedClasses[0].name);
      }
    }
  }, [isTeacher, allowedClasses, reportClassFilter]);

  // Scoped students for report cards
  const filteredStudentsForReport = React.useMemo(() => {
    return filterStudentsForTeacherScope(students, currentUser, reportClassFilter, classes, isAdmin);
  }, [students, currentUser, reportClassFilter, classes, isAdmin]);

  const [reportStudentId, setReportStudentId] = useState<string>(() => {
    return filteredStudentsForReport[0]?.id || students[0]?.id || '';
  });

  // Ensure reportStudentId is valid when filtered list changes
  React.useEffect(() => {
    if (filteredStudentsForReport.length > 0) {
      const exists = filteredStudentsForReport.some((s) => s.id === reportStudentId);
      if (!exists) {
        setReportStudentId(filteredStudentsForReport[0].id);
      }
    }
  }, [filteredStudentsForReport, reportStudentId]);

  const [reportCardSubView, setReportCardSubView] = useState<'transcript' | 'progress-chart'>('transcript');

  // Check if active selected class is Pre-School / Lower Primary
  const isCurrentClassLowerPrimary = isLowerPrimaryOrPreschool(selectedClass);

  // Marks inputs state for active class & subject
  const classStudents = React.useMemo(() => {
    return students.filter(
      (s) => normalizeClassKey(s.className) === normalizeClassKey(selectedClass)
    );
  }, [students, selectedClass]);
  const [tempScores, setTempScores] = useState<
    Record<string, { rawScore: number; specialStatus?: 'None' | 'IC' | 'Audit'; remarks?: string }>
  >({});
  const [marksSavedBanner, setMarksSavedBanner] = useState<string | null>(null);
  const [appraisalDraft, setAppraisalDraft] = useState<string>('');
  const [appraisalSavedMsg, setAppraisalSavedMsg] = useState<string | null>(null);
  const [reportPromoOutcome, setReportPromoOutcome] = useState<'Promoted' | 'Retained' | 'Graduated'>('Promoted');
  const [reportPromoTarget, setReportPromoTarget] = useState<string>('');
  const [reportPromoMsg, setReportPromoMsg] = useState<string | null>(null);

  const handleScoreChange = (
    studentId: string,
    field: 'rawScore' | 'specialStatus' | 'remarks',
    val: any
  ) => {
    setTempScores((prev) => {
      const current = prev[studentId] || { rawScore: 85, specialStatus: 'None', remarks: '' };
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: val
        }
      };
    });
  };

  const handleSaveMarks = () => {
    const newMarks: Omit<MarkEntry, 'id'>[] = classStudents.map((std) => {
      const existing = getMarksForStudent(std, marks, { examId: selectedExam, term: currentTerm, deduplicateBySubject: false }).find(
        (m) => (m.subject || m.subjectName || '').toLowerCase() === selectedSubject.toLowerCase()
      );
      const entry = tempScores[std.id];
      const rawScore = entry?.rawScore ?? existing?.totalScore ?? existing?.score ?? 85;
      const specialStatus = entry?.specialStatus ?? (existing?.specialStatus as any) ?? 'None';
      const totalScore = Math.min(100, Math.max(0, rawScore));
      
      const gradeResult = calculateGradeForClass(totalScore, selectedClass, specialStatus);
      
      let defaultRemark = '';
      if (specialStatus === 'IC') {
        defaultRemark = 'Incomplete assessment - pending required makeup';
      } else if (specialStatus === 'Audit') {
        defaultRemark = 'Audited coursework';
      } else if (isCurrentClassLowerPrimary) {
        if (totalScore >= 92) defaultRemark = 'Distinction - Exemplary conceptual understanding and neat presentation';
        else if (totalScore >= 85) defaultRemark = 'Excellent - High aptitude and steady focus';
        else if (totalScore >= 78) defaultRemark = 'Very Good - Shows great curiosity and solid mastery';
        else if (totalScore >= 71) defaultRemark = 'Good - Active learner with commendable effort';
        else if (totalScore >= 64) defaultRemark = 'Average - Capable of higher performance with guidance';
        else if (totalScore >= 57) defaultRemark = 'Fair - Steady progress; practice recommended';
        else if (totalScore >= 50) defaultRemark = 'Barely Satisfactory - Needs closer supervision';
        else if (totalScore >= 43) defaultRemark = 'Pass - Basic threshold achieved; needs remedial work';
        else if (totalScore >= 36) defaultRemark = 'Weak Pass - Intensive support required';
        else defaultRemark = 'Requires urgent teacher-parent remedial intervention';
      } else {
        if (totalScore >= 80) defaultRemark = 'Outstanding analytical grasp & exemplary performance';
        else if (totalScore >= 75) defaultRemark = 'Very good mastery of key subject concepts';
        else if (totalScore >= 70) defaultRemark = 'Good comprehension and steady academic effort';
        else if (totalScore >= 65) defaultRemark = 'Average grasp; with sustained focus can attain higher ranks';
        else if (totalScore >= 60) defaultRemark = 'Fair performance; needs more regular practice';
        else if (totalScore >= 55) defaultRemark = 'Barely satisfactory; requires closer academic supervision';
        else if (totalScore >= 50) defaultRemark = 'Weak pass; targeted remedial support strongly recommended';
        else defaultRemark = 'Failed to meet minimum passing threshold; urgent intervention required';
      }

      const userRemarks = entry?.remarks || existing?.remarks || defaultRemark;

      return {
        examId: selectedExam,
        studentId: std.id,
        admissionNo: std.admissionNo,
        studentName: `${std.firstName} ${std.lastName}`,
        className: selectedClass,
        subject: selectedSubject,
        subjectName: selectedSubject,
        score: totalScore,
        totalScore,
        grade: gradeResult.grade,
        gradePoint: gradeResult.gradePoint,
        interpretation: gradeResult.interpretation,
        specialStatus,
        remarks: userRemarks,
        remark: userRemarks,
        term: normalizeTermName(currentTerm),
        academicYear
      };
    });

    bulkRecordMarks(newMarks);
    setMarksSavedBanner(
      `Saved ${formatTermLabel(currentTerm)} marks for ${newMarks.length} student(s) in ${selectedSubject}. Report cards updated across Student Profiles and the Parent Portal.`
    );
    setTimeout(() => setMarksSavedBanner(null), 5000);
  };

  const fallbackReportStudent: Student = {
    id: 'std-demo-01',
    admissionNo: 'GWD-2025-089',
    firstName: 'Kwame',
    lastName: 'Mensah',
    gender: 'Male',
    dateOfBirth: '2016-04-12',
    classId: 'cls-pri2',
    className: 'Primary 2 (Grade 2)',
    classTeacher: 'Mrs. Grace Annan',
    section: 'A',
    rollNo: '04',
    guardianName: 'Mr. Kofi Mensah',
    guardianPhone: '0244123456',
    guardianEmail: 'kofi.mensah@gmail.com',
    address: 'Cape Coast, Ghana',
    photoUrl: '',
    status: 'Active',
    joinedDate: '2023-09-01',
    balanceDue: 0
  };

  const currentReportStudent =
    students.find((s) => s.id === reportStudentId) ||
    filteredStudentsForReport[0] ||
    students[0] ||
    fallbackReportStudent;

  const currentReportAppraisal = React.useMemo(
    () =>
      findStudentReportAppraisal(
        currentReportStudent?.id,
        currentReportStudent?.admissionNo,
        currentTerm,
        academicYear,
        reportAppraisals
      ),
    [currentReportStudent?.id, currentReportStudent?.admissionNo, currentTerm, academicYear, reportAppraisals]
  );

  React.useEffect(() => {
    setAppraisalDraft(currentReportAppraisal?.generalAppraisal || '');
  }, [currentReportStudent?.id, currentTerm, currentReportAppraisal?.generalAppraisal]);

  React.useEffect(() => {
    const nextCls = getNextPromotionClass(currentReportStudent?.className, classes);
    setReportPromoTarget(nextCls);
    setReportPromoOutcome(nextCls === 'Graduated (Alumni)' ? 'Graduated' : 'Promoted');
  }, [currentReportStudent?.id, currentReportStudent?.className, classes]);

  const isStudentLowerPrimary = isLowerPrimaryOrPreschool(currentReportStudent?.className);
  
  // Real recorded marks for this student across all filled subjects for the selected term
  const studentMarks: MarkEntry[] = getMarksForStudent(currentReportStudent, marks, {
    term: currentTerm,
    deduplicateBySubject: true
  });

  // Calculate Cumulative Stats
  const gpaStats = calculateJHSGPA(
    studentMarks.map((m) => ({
      gradePoint: m.gradePoint,
      score: m.totalScore ?? m.score,
      specialStatus: m.specialStatus
    })),
    currentReportStudent?.className
  );

  const totalRawSum = studentMarks.reduce((acc, curr) => acc + (curr.totalScore ?? curr.score ?? 0), 0);
  const averagePercentage = studentMarks.length > 0 ? Math.round((totalRawSum / studentMarks.length) * 10) / 10 : 0;

  // Compute average overall position/grade for lower primary
  const averagePositionResult = isStudentLowerPrimary
    ? calculateLowerPrimaryGrade(averagePercentage)
    : calculateJHSGrade(averagePercentage);

  // Class-by-class cumulative raw score & comparative class position for report student
  const reportStudentRanking = React.useMemo(
    () => calculateStudentClassRanking(currentReportStudent, students, marks, { term: currentTerm }),
    [currentReportStudent, students, marks, currentTerm]
  );

  // Distinct class groups authorized for the Class Positions & Raw Scores tab
  const rankingClassNames = React.useMemo(() => {
    const classSource = isTeacher ? allowedClasses : classes;
    const uniqueNames: string[] = [];
    const seenKeys = new Set<string>();

    const pushClass = (rawName?: string) => {
      if (!rawName) return;
      const key = normalizeClassKey(rawName) || rawName.toLowerCase().trim();
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        uniqueNames.push(rawName);
      }
    };

    classSource.forEach((c) => pushClass(c.name));
    if (!isTeacher) {
      students.forEach((s) => pushClass(s.className));
    }

    if (rankingClassFilter && rankingClassFilter !== 'All') {
      const targetKey = normalizeClassKey(rankingClassFilter) || rankingClassFilter.toLowerCase().trim();
      const matched = uniqueNames.filter(
        (name) => (normalizeClassKey(name) || name.toLowerCase().trim()) === targetKey
      );
      return matched.length > 0 ? matched : [rankingClassFilter];
    }

    return uniqueNames;
  }, [isTeacher, allowedClasses, classes, students, rankingClassFilter]);

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 font-['Outfit']">Exam Management & Report Cards</h2>
            <span className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${
              isCurrentClassLowerPrimary
                ? 'bg-amber-100 text-amber-950 border-amber-300'
                : 'bg-emerald-100 text-emerald-950 border-emerald-300'
            }`}>
              {isCurrentClassLowerPrimary ? 'Pre-School & Lower Primary Grading (Nursery – Basic 3)' : 'Upper Primary & JHS Numerical Grading (Basic 4 – JHS 3)'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Dual official assessment system: Pre-School & Lower Primary (Nursery to Basic 3: 1ST Distinction to 10TH Fail) and Upper Primary & JHS (Basic 4 to JHS 3: Numerical Grades 1 to 8).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <div className="inline-flex bg-emerald-950/5 p-1 rounded-xl border border-slate-200 gap-1">
              {SCHOOL_TERMS.map((termOpt) => {
                const isActiveTerm = normalizeTermName(currentTerm) === termOpt.value;
                return (
                  <button
                    key={termOpt.value}
                    type="button"
                    onClick={() => {
                      setCurrentTerm(termOpt.value);
                      setTempScores({});
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      isActiveTerm
                        ? 'bg-emerald-900 text-amber-300 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {termOpt.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-extrabold text-emerald-950">
              Active Term: {formatTermLabel(currentTerm)}
            </span>
          )}
          <button
            onClick={() => setActiveTab('report-card')}
            className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4 text-amber-300" />
            Generate Report Card
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 bg-white px-4 rounded-xl text-xs font-bold gap-4 sm:gap-6">
        <button
          onClick={() => setActiveTab('marks-entry')}
          className={`py-3.5 border-b-2 flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'marks-entry'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Edit className="w-4 h-4" />
          Marks Entry & Score Sheet
        </button>
        <button
          onClick={() => setActiveTab('class-ranking')}
          className={`py-3.5 border-b-2 flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'class-ranking'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Trophy className="w-4 h-4 text-amber-600" />
          Class Positions &amp; Raw Scores
        </button>
        <button
          onClick={() => setActiveTab('report-card')}
          className={`py-3.5 border-b-2 flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'report-card'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Award className="w-4 h-4" />
          Terminal Student Report Card
        </button>
        <button
          onClick={() => setActiveTab('schedules')}
          className={`py-3.5 border-b-2 flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'schedules'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Calendar className="w-4 h-4" />
          Exam Schedules & Timetables
        </button>
        <button
          onClick={() => setActiveTab('grading-scheme')}
          className={`py-3.5 border-b-2 flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'grading-scheme'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-4 h-4 text-emerald-700" />
          Official Grading Systems Reference
        </button>
      </div>

      {/* ========================================================================= */}
      {/* GRADING SCHEME QUICK REFERENCE BANNER (Collapsible) */}
      {/* ========================================================================= */}
      {showSchemeReference && activeTab !== 'grading-scheme' && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-emerald-800 text-amber-300 flex items-center justify-center text-xs font-black">
                ★
              </div>
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 font-['Outfit']">
                  {isCurrentClassLowerPrimary
                    ? 'GRACE WHITE DOVE SCHOOL COMPLEX • PRE-SCHOOL & LOWER PRIMARY GRADING (NURSERY TO BASIC 3)'
                    : 'UPPER PRIMARY & JHS NUMERICAL GRADING SYSTEM (BASIC 4 TO JHS 3)'}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {isCurrentClassLowerPrimary
                    ? 'Raw score percentage conversion into official position rank (1ST to 10TH) and qualitative interpretation.'
                    : 'Raw score conversion into official Numerical Grades (1 to 8) and qualitative evaluation.'}
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowSchemeReference(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
            >
              Hide <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>

          {isCurrentClassLowerPrimary ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs border border-slate-200 bg-white rounded-xl overflow-hidden">
                <thead className="bg-emerald-950 text-white font-bold uppercase text-[10px] border-b border-emerald-900">
                  <tr>
                    <th className="py-2.5 px-4">MARKS (%)</th>
                    <th className="py-2.5 px-4 text-center">POSITION / RANK</th>
                    <th className="py-2.5 px-4">INTERPRETATION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {LOWER_PRIMARY_GRADING_SCHEME.map((tier, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2 px-4 font-mono font-bold text-slate-800">{tier.scoreRangeLabel}</td>
                      <td className="py-2 px-4 text-center">
                        <span className={`px-2.5 py-0.5 rounded font-black text-xs border ${tier.badgeClass}`}>
                          {tier.position}
                        </span>
                      </td>
                      <td className="py-2 px-4 font-bold text-slate-800">{tier.interpretation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs border border-slate-200 bg-white rounded-xl overflow-hidden">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Raw Score</th>
                    <th className="py-2 px-3 text-center">Grade (1 – 8)</th>
                    <th className="py-2 px-3">Interpretation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {JHS_GRADING_SCHEME.map((tier, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="py-1.5 px-3 font-bold text-slate-800">{tier.scoreRangeLabel}</td>
                      <td className="py-1.5 px-3 text-center">
                        <span className={`px-2.5 py-0.5 rounded font-black text-xs border ${tier.badgeClass}`}>
                          Grade {tier.grade}
                        </span>
                      </td>
                      <td className="py-1.5 px-3 font-sans font-medium text-slate-700">{tier.interpretation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: MARKS ENTRY & SCORE SHEET */}
      {/* ========================================================================= */}
      {activeTab === 'marks-entry' && (
        <div className="space-y-4">
          {/* Teacher Scope Notification */}
          {isTeacher && (
            <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-800 shrink-0" />
                <div>
                  <span className="font-bold text-emerald-950">
                    {isJHS ? 'Junior High School Department Scope' : `Class Teacher Scope: ${currentUser?.assignedClass || selectedClass}`}
                  </span>
                  <p className="text-[11px] text-emerald-800">
                    {isJHS
                      ? 'As a JHS subject teacher, you can switch and record marks across JHS 1, JHS 2, and JHS 3. Access to Primary and Pre-School marks is locked.'
                      : `You are authorized to view and enter marks strictly for ${currentUser?.assignedClass || selectedClass}. Access to other classes or Creche is restricted.`}
                  </p>
                </div>
              </div>
              <span className="bg-emerald-800 text-amber-300 font-bold px-2.5 py-1 rounded-lg text-[10px] shrink-0 uppercase tracking-wide">
                {isJHS ? 'JHS 1 – JHS 3 Access' : 'Assigned Class Only'}
              </span>
            </div>
          )}

          {marksSavedBanner && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{marksSavedBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setMarksSavedBanner(null)}
                className="text-emerald-700 hover:text-emerald-950 font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <span className="font-semibold text-slate-600 mr-2">Term:</span>
                {isAdmin ? (
                  <select
                    value={normalizeTermName(currentTerm)}
                    onChange={(e) => {
                      setCurrentTerm(e.target.value);
                      setTempScores({});
                    }}
                    className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-1.5 font-bold text-emerald-950 cursor-pointer"
                  >
                    {SCHOOL_TERMS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="inline-block bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 font-bold text-emerald-950">
                    {formatTermLabel(currentTerm)}
                  </span>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Exam:</span>
                <select
                  value={selectedExam}
                  onChange={(e) => setSelectedExam(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                >
                  <option value="term-exam-01">Terminal Examination ({formatTermLabel(currentTerm)})</option>
                  <option value="mid-term-01">Mid-Term Assessment</option>
                  <option value="class-assessment-01">Monthly Class Assessment</option>
                  <option value="mock-jhs-01">JHS BECE Mock Examination</option>
                </select>
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Class Level:</span>
                {isTeacher && !isJHS && allowedClasses.length === 1 ? (
                  <div className="inline-flex items-center gap-1.5 bg-slate-100 border border-slate-300 rounded-lg px-3 py-1.5 font-bold text-slate-800">
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    <span>{allowedClasses[0].name}</span>
                    <span className="text-[9px] bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-extrabold ml-1">Class Teacher Only</span>
                  </div>
                ) : isTeacher ? (
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                  >
                    <optgroup label={isJHS ? 'Junior High School (JHS 1 to 3) - Department Access' : 'Allowed Classes'}>
                      {allowedClasses.map((c) => (
                        <option key={`opt-${c.id || c.name}`} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                ) : (
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                  >
                    <optgroup label="Pre-School (Nursery to KG)">
                      <option value="Creche">Creche</option>
                      <option value="Nursery 1">Nursery 1</option>
                      <option value="Nursery 2">Nursery 2</option>
                      <option value="Kindergarten 1 (KG 1)">Kindergarten 1 (KG 1)</option>
                      <option value="Kindergarten 2 (KG 2)">Kindergarten 2 (KG 2)</option>
                    </optgroup>
                    <optgroup label="Lower Primary (Basic 1 to Basic 3)">
                      <option value="Primary 1 (Grade 1)">Primary 1 (Grade 1 / Basic 1)</option>
                      <option value="Primary 2 (Grade 2)">Primary 2 (Grade 2 / Basic 2)</option>
                      <option value="Primary 3 (Grade 3)">Primary 3 (Grade 3 / Basic 3)</option>
                    </optgroup>
                    <optgroup label="Upper Primary (Basic 4 to Basic 6)">
                      <option value="Primary 4 (Grade 4)">Primary 4 (Grade 4 / Basic 4)</option>
                      <option value="Primary 5 (Grade 5)">Primary 5 (Grade 5 / Basic 5)</option>
                      <option value="Primary 6 (Grade 6)">Primary 6 (Grade 6 / Basic 6)</option>
                    </optgroup>
                    <optgroup label="Junior High School (JHS 1 to JHS 3)">
                      <option value="JHS 1 (Grade 7)">JHS 1 (Grade 7 / Basic 7)</option>
                      <option value="JHS 2 (Grade 8)">JHS 2 (Grade 8 / Basic 8)</option>
                      <option value="JHS 3 (Grade 9)">JHS 3 (Grade 9 / Basic 9)</option>
                    </optgroup>
                  </select>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Subject:</span>
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-emerald-950"
                >
                  {isCurrentClassLowerPrimary ? (
                    <>
                      <option value="Mathematics">Mathematics (Numeracy)</option>
                      <option value="English Language">English Language (Literacy & Phonics)</option>
                      <option value="Natural Science">Natural Science</option>
                      <option value="Our World Our People">Our World Our People (OWOP)</option>
                      <option value="Religious & Moral Education (RME)">Religious & Moral Education (RME)</option>
                      <option value="Creative Arts & Craft">Creative Arts & Craft</option>
                      <option value="Computing (ICT)">Computing (ICT)</option>
                      <option value="Ghanaian Language (Twi)">Ghanaian Language (Twi)</option>
                      <option value="French Language">French Language</option>
                      <option value="Rhymes & Letter Sounds">Rhymes & Letter Sounds</option>
                    </>
                  ) : (
                    <>
                      <option value="Mathematics">Mathematics</option>
                      <option value="Integrated Science">Integrated Science</option>
                      <option value="English Language">English Language</option>
                      <option value="Social Studies">Social Studies</option>
                      <option value="Computing & ICT">Computing & ICT</option>
                      <option value="French Language">French Language</option>
                      <option value="Religious & Moral Education (RME)">Religious & Moral Education (RME)</option>
                      <option value="Creative Arts & Design">Creative Arts & Design</option>
                      <option value="Career Technology">Career Technology</option>
                      <option value="Ghanaian Language & Culture">Ghanaian Language & Culture</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!showSchemeReference && (
                <button
                  type="button"
                  onClick={() => setShowSchemeReference(true)}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5" />
                  Show Grading Key
                </button>
              )}
              <button
                onClick={handleSaveMarks}
                className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle className="w-4 h-4 text-amber-300" />
                Save & Commit Marks
              </button>
            </div>
          </div>

          {/* Marks Entry Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-3 bg-emerald-950 text-white flex items-center justify-between text-xs">
              <span className="font-bold font-['Outfit']">
                Score Sheet: {selectedClass} • {selectedSubject}
              </span>
              <span className="text-amber-300 font-semibold">
                {isCurrentClassLowerPrimary
                  ? 'Pre-School & Lower Primary Conversion (1ST Distinction - 10TH Fail)'
                  : 'JHS Raw Score Conversion Scheme (80-100 A to Below 50 E)'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 uppercase text-[10px] tracking-wider font-bold border-b border-slate-200">
                    <th className="py-3 px-3 w-14">Roll</th>
                    <th className="py-3 px-3">Student Name</th>
                    <th className="py-3 px-3">Admission #</th>
                    <th className="py-3 px-3 text-center font-black text-slate-900">Raw Score (0 - 100)</th>
                    <th className="py-3 px-3 text-center">Subject Grade</th>
                    <th className="py-3 px-3">Interpretation</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-center">Compiled Raw Score</th>
                    <th className="py-3 px-3 text-center">Overall Pos.</th>
                    <th className="py-3 px-3">Remarks / Appraisal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classStudents.map((std) => {
                    const existing = getMarksForStudent(std, marks, { examId: selectedExam, term: currentTerm, deduplicateBySubject: false }).find(
                      (m) => (m.subject || m.subjectName || '').toLowerCase() === selectedSubject.toLowerCase()
                    );
                    const rawSc = tempScores[std.id]?.rawScore ?? existing?.totalScore ?? existing?.score ?? 85;
                    const specialStatus = tempScores[std.id]?.specialStatus ?? (existing?.specialStatus as any) ?? 'None';
                    const totalSc = Math.min(100, Math.max(0, rawSc));
                    const gradeResult = calculateGradeForClass(totalSc, selectedClass, specialStatus);
                    const remarksVal = tempScores[std.id]?.remarks ?? existing?.remarks ?? '';
                    const stdRanking = calculateStudentClassRanking(std, students, marks, { term: currentTerm });

                    return (
                      <tr key={std.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3 font-mono font-bold text-slate-500">{std.rollNo || '—'}</td>
                        <td className="py-3 px-3 font-bold text-slate-900">
                          {std.firstName} {std.lastName}
                        </td>
                        <td className="py-3 px-3 font-mono text-emerald-950 font-semibold">{std.admissionNo}</td>
                        <td className="py-3 px-3 text-center">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={specialStatus === 'IC' || specialStatus === 'Audit' ? '' : rawSc}
                            placeholder={specialStatus === 'IC' ? 'IC' : specialStatus === 'Audit' ? 'AUDIT' : '0-100'}
                            disabled={specialStatus === 'IC' || specialStatus === 'Audit'}
                            onChange={(e) => handleScoreChange(std.id, 'rawScore', Number(e.target.value))}
                            className="w-20 border border-slate-300 rounded-lg px-2.5 py-1.5 text-center font-mono font-bold text-slate-900 focus:ring-2 focus:ring-emerald-600 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </td>
                        
                        {isCurrentClassLowerPrimary ? (
                          <td className="py-3 px-3 text-center">
                            <span className={`px-2.5 py-0.5 rounded font-black text-xs border ${gradeResult.badgeClass}`}>
                              {gradeResult.position || gradeResult.grade}
                            </span>
                          </td>
                        ) : (
                          <td className="py-3 px-3 text-center">
                            <span className={`px-2.5 py-0.5 rounded font-black text-xs border ${gradeResult.badgeClass}`}>
                              Grade {gradeResult.grade}
                            </span>
                          </td>
                        )}

                        <td className="py-3 px-3 font-bold text-slate-800">
                          {gradeResult.interpretation}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={specialStatus}
                            onChange={(e) => handleScoreChange(std.id, 'specialStatus', e.target.value)}
                            className="border border-slate-200 rounded-lg px-2 py-1 bg-slate-50 font-semibold text-[11px]"
                          >
                            <option value="None">Regular</option>
                            <option value="IC">Incomplete (IC)</option>
                            <option value="Audit">Audit</option>
                          </select>
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-extrabold text-emerald-950">
                          {stdRanking.subjectsCount > 0 ? (
                            <span>
                              {stdRanking.totalRawScore}
                              <span className="text-[10px] text-slate-400 font-normal">/{stdRanking.maxPossibleScore}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {stdRanking.rank !== null ? (
                            <span className={`px-2 py-0.5 rounded-md font-black text-[11px] border ${
                              stdRanking.rank === 1
                                ? 'bg-amber-100 text-amber-950 border-amber-300'
                                : stdRanking.rank === 2
                                ? 'bg-slate-100 text-slate-800 border-slate-300'
                                : stdRanking.rank === 3
                                ? 'bg-orange-100 text-orange-900 border-orange-300'
                                : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                            }`}>
                              {stdRanking.shortPositionLabel}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <input
                            type="text"
                            placeholder="Auto or custom appraisal"
                            value={remarksVal}
                            onChange={(e) => handleScoreChange(std.id, 'remarks', e.target.value)}
                            className="w-full min-w-[180px] border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 text-xs focus:ring-2 focus:ring-emerald-600 outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1B: CLASS POSITIONS & CUMULATIVE RAW SCORES (CLASS BY CLASS) */}
      {/* ========================================================================= */}
      {activeTab === 'class-ranking' && (
        <div className="space-y-5">
          {/* Controls */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <span className="font-semibold text-slate-600 mr-2">Class View:</span>
                {isTeacher && !isJHS && allowedClasses.length === 1 ? (
                  <div className="inline-flex items-center gap-1.5 bg-slate-100 border border-slate-300 rounded-lg px-3 py-1.5 font-bold text-slate-800">
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    <span>{allowedClasses[0].name}</span>
                  </div>
                ) : (
                  <select
                    value={rankingClassFilter}
                    onChange={(e) => setRankingClassFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                  >
                    <option value="All">
                      {isJHS ? 'All JHS Classes (Class by Class)' : 'All School Classes (Class by Class)'}
                    </option>
                    {(isTeacher ? allowedClasses : classes).map((c) => (
                      <option key={`rk-${c.id || c.name}`} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Term:</span>
                {isAdmin ? (
                  <select
                    value={normalizeTermName(currentTerm)}
                    onChange={(e) => setCurrentTerm(e.target.value)}
                    className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-1.5 font-bold text-emerald-950 cursor-pointer"
                  >
                    {SCHOOL_TERMS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="inline-block bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 font-bold text-emerald-950">
                    {formatTermLabel(currentTerm)}
                  </span>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Score Scope:</span>
                <select
                  value={rankingExamFilter}
                  onChange={(e) => setRankingExamFilter(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                >
                  <option value="all">All Recorded Subjects Combined (Cumulative Raw Score)</option>
                  <option value="term-exam-01">Terminal Examination ({formatTermLabel(currentTerm)})</option>
                  <option value="mid-term-01">Mid-Term Assessment</option>
                  <option value="class-assessment-01">Monthly Class Assessment</option>
                  <option value="mock-jhs-01">JHS BECE Mock Examination</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                printReportSheet(
                  'class-by-class-ranking-sheet',
                  `Grace White Dove Class Raw Score Positions - ${rankingClassFilter === 'All' ? 'All Classes' : rankingClassFilter} (${formatTermLabel(currentTerm)})`
                )
              }
              className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4 text-amber-300" />
              Print Class Merit List
            </button>
          </div>

          <div id="class-by-class-ranking-sheet" className="space-y-6">
            {rankingClassNames.map((clsName) => {
              const leaderboard = getClassRawScoreLeaderboard(clsName, students, marks, {
                examId: rankingExamFilter,
                term: currentTerm
              });
              if (leaderboard.length === 0) return null;

              const assessed = leaderboard.filter((e) => e.scoredSubjectsCount > 0);
              const highestTotal = assessed.length > 0 ? Math.max(...assessed.map((e) => e.totalRawScore)) : 0;
              const avgTotal =
                assessed.length > 0
                  ? Math.round((assessed.reduce((s, e) => s + e.totalRawScore, 0) / assessed.length) * 10) / 10
                  : 0;

              return (
                <div
                  key={clsName}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden break-inside-avoid"
                >
                  <div className="bg-emerald-950 text-white p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-amber-400 text-emerald-950 flex items-center justify-center shrink-0">
                        <Trophy className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-extrabold font-['Outfit']">
                          {clsName} — Class Raw Score &amp; Position Sheet
                        </h3>
                        <p className="text-[11px] text-emerald-200">
                          {leaderboard.length} Enrolled • {assessed.length} Assessed &amp; Positioned • Sum of all recorded subject marks
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <div className="bg-white/10 px-3 py-1.5 rounded-xl border border-white/15 text-center">
                        <span className="text-[9px] uppercase text-emerald-200 block font-bold">Highest Total</span>
                        <span className="font-mono font-black text-amber-300">
                          {assessed.length > 0 ? highestTotal : '—'}
                        </span>
                      </div>
                      <div className="bg-white/10 px-3 py-1.5 rounded-xl border border-white/15 text-center">
                        <span className="text-[9px] uppercase text-emerald-200 block font-bold">Class Avg Total</span>
                        <span className="font-mono font-black text-white">
                          {assessed.length > 0 ? avgTotal : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700 uppercase text-[10px] tracking-wider font-bold border-b border-slate-200">
                          <th className="py-3 px-3 text-center w-24">Overall Position</th>
                          <th className="py-3 px-3 w-16">Roll #</th>
                          <th className="py-3 px-3">Student Name</th>
                          <th className="py-3 px-3">Admission #</th>
                          <th className="py-3 px-3 text-center">Subjects</th>
                          <th className="py-3 px-3 text-center">Compiled Raw Score</th>
                          <th className="py-3 px-3 text-center">Average (%)</th>
                          <th className="py-3 px-3">Overall Standing</th>
                          <th className="py-3 px-3 text-right print:hidden">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {leaderboard.map((entry) => (
                          <tr
                            key={entry.student.id}
                            className={`hover:bg-slate-50/80 transition-colors ${
                              entry.rank === 1 ? 'bg-amber-50/40' : ''
                            }`}
                          >
                            <td className="py-3 px-3 text-center">
                              {entry.rank !== null ? (
                                <span
                                  className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-lg font-black text-xs border ${
                                    entry.rank === 1
                                      ? 'bg-amber-400 text-emerald-950 border-amber-500 shadow-2xs'
                                      : entry.rank === 2
                                      ? 'bg-slate-200 text-slate-900 border-slate-300'
                                      : entry.rank === 3
                                      ? 'bg-orange-100 text-orange-950 border-orange-300'
                                      : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                  }`}
                                >
                                  {entry.ordinalRank}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-semibold">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-slate-500">
                              {entry.student.rollNo || '—'}
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900">
                              {entry.student.firstName} {entry.student.lastName}
                            </td>
                            <td className="py-3 px-3 font-mono text-emerald-900 font-semibold">
                              {entry.student.admissionNo}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold text-slate-700">
                              {entry.subjectsCount}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-black text-emerald-950 text-sm">
                              {entry.scoredSubjectsCount > 0 ? (
                                <>
                                  {entry.totalRawScore}
                                  <span className="text-[10px] font-normal text-slate-400">
                                    {' '}
                                    / {entry.maxPossibleScore}
                                  </span>
                                </>
                              ) : (
                                <span className="text-slate-400 font-normal text-xs">No Marks</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold text-slate-800">
                              {entry.scoredSubjectsCount > 0 ? `${entry.averageScore}%` : '—'}
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-700">
                              {entry.gradeResult?.interpretation || 'Pending Marks'}
                            </td>
                            <td className="py-3 px-3 text-right print:hidden">
                              <button
                                type="button"
                                onClick={() => {
                                  setReportClassFilter(entry.student.className);
                                  setReportStudentId(entry.student.id);
                                  setActiveTab('report-card');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-800 text-emerald-900 hover:text-white font-bold text-[11px] transition-colors cursor-pointer"
                              >
                                Report Card
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}

            {rankingClassNames.every(
              (clsName) => getClassRawScoreLeaderboard(clsName, students, marks, { examId: rankingExamFilter, term: currentTerm }).length === 0
            ) && (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-slate-700">No Enrolled Students Found for Selected Class</p>
                <p className="text-xs text-slate-500">Select a class with enrolled students and recorded marks to view class positions.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: TERMINAL STUDENT REPORT CARD */}
      {/* ========================================================================= */}
      {activeTab === 'report-card' && (
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <span className="font-semibold text-slate-600 mr-2">Filter Class:</span>
                {isTeacher && !isJHS && allowedClasses.length === 1 ? (
                  <div className="inline-flex items-center gap-1.5 bg-slate-100 border border-slate-300 rounded-lg px-3 py-1.5 font-bold text-slate-800">
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    <span>{allowedClasses[0].name}</span>
                    <span className="text-[9px] bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-extrabold ml-1">Class Teacher Only</span>
                  </div>
                ) : isTeacher ? (
                  <select
                    value={reportClassFilter}
                    onChange={(e) => setReportClassFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                  >
                    <optgroup label={isJHS ? 'Junior High School (JHS 1 to 3) - Department Access' : 'Allowed Classes'}>
                      {allowedClasses.map((c) => (
                        <option key={`report-opt-${c.id || c.name}`} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                ) : (
                  <select
                    value={reportClassFilter}
                    onChange={(e) => setReportClassFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                  >
                    <option value="All">All School Classes</option>
                    <optgroup label="Pre-School & Lower Primary (Nursery - Basic 3)">
                      <option value="Creche">Creche</option>
                      <option value="Nursery 1">Nursery 1</option>
                      <option value="Nursery 2">Nursery 2</option>
                      <option value="Kindergarten 1 (KG 1)">Kindergarten 1 (KG 1)</option>
                      <option value="Kindergarten 2 (KG 2)">Kindergarten 2 (KG 2)</option>
                      <option value="Primary 1 (Grade 1)">Primary 1 (Grade 1)</option>
                      <option value="Primary 2 (Grade 2)">Primary 2 (Grade 2)</option>
                      <option value="Primary 3 (Grade 3)">Primary 3 (Grade 3)</option>
                    </optgroup>
                    <optgroup label="Upper Primary & JHS (Basic 4 - JHS 3)">
                      <option value="Primary 4 (Grade 4)">Primary 4 (Grade 4)</option>
                      <option value="Primary 5 (Grade 5)">Primary 5 (Grade 5)</option>
                      <option value="Primary 6 (Grade 6)">Primary 6 (Grade 6)</option>
                      <option value="JHS 1 (Grade 7)">JHS 1 (Grade 7)</option>
                      <option value="JHS 2 (Grade 8)">JHS 2 (Grade 8)</option>
                      <option value="JHS 3 (Grade 9)">JHS 3 (Grade 9)</option>
                    </optgroup>
                  </select>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Term:</span>
                {isAdmin ? (
                  <select
                    value={normalizeTermName(currentTerm)}
                    onChange={(e) => setCurrentTerm(e.target.value)}
                    className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-1.5 font-bold text-emerald-950 cursor-pointer"
                  >
                    {SCHOOL_TERMS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="inline-block bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 font-bold text-emerald-950">
                    {formatTermLabel(currentTerm)}
                  </span>
                )}
              </div>

              <div>
                <span className="font-semibold text-slate-600 mr-2">Select Student:</span>
                <select
                  value={reportStudentId}
                  onChange={(e) => setReportStudentId(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 font-bold text-slate-900 max-w-xs"
                >
                  {filteredStudentsForReport.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} ({s.className}) - Roll: {s.rollNo || '00'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* View Mode Toggle Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setReportCardSubView('transcript')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    reportCardSubView === 'transcript'
                      ? 'bg-emerald-950 text-amber-300 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Official Terminal Sheet
                </button>
                <button
                  type="button"
                  onClick={() => setReportCardSubView('progress-chart')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    reportCardSubView === 'progress-chart'
                      ? 'bg-emerald-950 text-amber-300 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  3-Term Academic Progress (Recharts)
                </button>
              </div>

              {reportCardSubView === 'transcript' && (
                <button
                  onClick={() => printReportSheet('official-terminal-report-sheet', `Grace White Dove Report - ${currentReportStudent.firstName} ${currentReportStudent.lastName}`)}
                  className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold text-xs rounded-xl shadow-xs flex items-center gap-2 cursor-pointer transition-all"
                >
                  <Printer className="w-4 h-4 text-amber-300" />
                  Print Official Report Card
                </button>
              )}
            </div>
          </div>

          {/* ============================================================= */}
          {/* VIEW A: 3-TERM ACADEMIC PROGRESS (RECHARTS BAR CHART) */}
          {/* ============================================================= */}
          {reportCardSubView === 'progress-chart' && (
            <div className="max-w-4xl mx-auto space-y-4 animate-in fade-in duration-150">
              <AcademicProgressChart
                student={currentReportStudent}
                marks={marks}
                exams={exams}
                students={students}
                academicYear={academicYear}
                showCardWrapper={true}
              />
            </div>
          )}

          {/* ============================================================= */}
          {/* VIEW B: PRINTABLE OFFICIAL TERMINAL REPORT CARD SHEET */}
          {/* ============================================================= */}
          {reportCardSubView === 'transcript' && (
          <div
            id="official-terminal-report-sheet"
            className="print-area printable-sheet report-card-print-sheet bg-white rounded-3xl border-2 border-emerald-950 p-6 sm:p-8 shadow-xl max-w-4xl mx-auto text-xs space-y-3.5 print:space-y-0 print:border-none print:shadow-none print:p-0 print:m-0 print:max-w-full relative"
          >
            {/* 1. Official Header & School Identity */}
            <div className="border-b-2 border-emerald-950 pb-2.5 print:pb-1.5 text-center relative shrink-0">
              <div className="flex items-center justify-center gap-3 mb-1 print:mb-0.5">
                <SchoolLogo
                  alt="Grace White Dove Logo"
                  className="w-14 h-14 print:w-12 print:h-12 rounded-xl object-contain bg-white p-1 shadow-xs border border-amber-400 shrink-0"
                />
                <div className="text-center sm:text-left">
                  <h1 className="text-xl sm:text-2xl print:text-xl font-black text-emerald-950 uppercase tracking-tight font-['Outfit']">
                    Grace White Dove School Complex
                  </h1>
                  <p className="text-xs print:text-[9.5pt] text-slate-600 font-semibold uppercase tracking-wider">
                    Official Terminal Student Continuous Assessment & Evaluation Report
                  </p>
                  <p className="text-[11px] print:text-[8.5pt] text-slate-500 font-mono">
                    Tel: 0244403541 | Email: whitedovesch2014@gmail.com | Cape Coast, Ghana
                  </p>
                </div>
              </div>

              <div className="inline-block bg-emerald-950 text-amber-400 text-[10px] print:text-[9pt] font-black uppercase px-3 py-0.5 rounded-full tracking-wider mt-0.5">
                {isStudentLowerPrimary 
                  ? `Pre-School & Lower Primary Academic Transcript • ${formatTermLabel(currentTerm)} (${academicYear})`
                  : `Upper Primary & JHS Standard Academic Transcript • ${formatTermLabel(currentTerm)} (${academicYear})`}
              </div>
            </div>

            {/* 2. Student Particulars Card */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 print:gap-1.5 bg-emerald-50/70 p-3 print:p-2 rounded-xl border border-emerald-300 text-xs print:text-[9pt] shrink-0 print:my-1">
              <div>
                <span className="text-emerald-900 block text-[9px] print:text-[8pt] uppercase font-bold">Student Name</span>
                <span className="font-black text-slate-900 text-xs print:text-[9pt]">
                  {currentReportStudent.firstName} {currentReportStudent.lastName}
                </span>
              </div>
              <div>
                <span className="text-emerald-900 block text-[9px] print:text-[8pt] uppercase font-bold">Admission Number</span>
                <span className="font-mono font-bold text-slate-900">{currentReportStudent.admissionNo}</span>
              </div>
              <div>
                <span className="text-emerald-900 block text-[9px] print:text-[8pt] uppercase font-bold">Class & Section</span>
                <span className="font-extrabold text-emerald-950">
                  {currentReportStudent.className} (Sec {currentReportStudent.section || 'A'})
                </span>
              </div>
              <div>
                <span className="text-emerald-900 block text-[9px] print:text-[8pt] uppercase font-bold">Roll / Class Position</span>
                <span className="font-bold text-slate-900">
                  Roll #{currentReportStudent.rollNo || '01'} •{' '}
                  <strong className="text-emerald-950">{reportStudentRanking.positionLabel}</strong>
                </span>
              </div>
            </div>

            {/* 3. Academic KPI Banner */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 print:gap-1.5 shrink-0 print:my-1">
              <div className="bg-amber-50 border border-amber-300 p-2.5 print:p-1.5 rounded-lg text-center">
                <span className="text-[9px] print:text-[8pt] font-extrabold uppercase text-amber-900 block">Overall Position</span>
                <span className="text-xl print:text-base font-black text-emerald-950 font-['Outfit']">
                  {reportStudentRanking.rank !== null ? reportStudentRanking.shortPositionLabel : '—'}
                </span>
                {reportStudentRanking.rank !== null && (
                  <span className="block text-[9px] font-semibold text-amber-800">
                    Compiled raw score ({reportStudentRanking.assessedCount} ranked)
                  </span>
                )}
              </div>
              <div className="bg-emerald-50 border border-emerald-200 p-2.5 print:p-1.5 rounded-lg text-center">
                <span className="text-[9px] print:text-[8pt] font-extrabold uppercase text-emerald-800 block">Compiled Raw Score</span>
                <span className="text-xl print:text-base font-black text-emerald-950 font-mono font-['Outfit']">
                  {studentMarks.length > 0
                    ? `${reportStudentRanking.totalRawScore}/${reportStudentRanking.maxPossibleScore}`
                    : '—'}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 p-2.5 print:p-1.5 rounded-lg text-center">
                <span className="text-[9px] print:text-[8pt] font-extrabold uppercase text-slate-500 block">Average Score</span>
                <span className="text-xl print:text-base font-black text-emerald-950 font-mono font-['Outfit']">
                  {studentMarks.length > 0 ? `${averagePercentage}%` : '—'}
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 p-2.5 print:p-1.5 rounded-lg text-center">
                <span className="text-[9px] print:text-[8pt] font-extrabold uppercase text-slate-500 block">
                  Overall Standing
                </span>
                <span className="text-xs print:text-[8.5pt] font-black text-emerald-800 block mt-0.5">
                  {studentMarks.length > 0 ? averagePositionResult.interpretation : 'Pending Marks'}
                </span>
                {studentMarks.length > 0 && (
                  <span className="block text-[9px] font-semibold text-slate-500">
                    {studentMarks.length} Subject(s)
                  </span>
                )}
              </div>
            </div>

            {/* 4. Detailed Assessment Breakdown Table */}
            {studentMarks.length > 0 ? (
            <div className="overflow-x-auto print:overflow-visible print:my-1 flex-1">
              <table className="w-full text-left border-collapse border border-slate-300 text-xs print:text-[8.5pt]">
                <thead>
                  <tr className="bg-emerald-950 text-white uppercase text-[9.5px] print:text-[8pt] tracking-wider font-bold">
                    <th className="py-2 px-2.5 print:py-1.5 print:px-2 border border-emerald-900">Subject Name</th>
                    <th className="py-2 px-2.5 print:py-1.5 print:px-2 border border-emerald-900 text-center">Raw Score</th>
                    <th className="py-2 px-2.5 print:py-1.5 print:px-2 border border-emerald-900 text-center">Subject Grade</th>
                    <th className="py-2 px-2.5 print:py-1.5 print:px-2 border border-emerald-900 text-center">Interpretation</th>
                    <th className="py-2 px-2.5 print:py-1.5 print:px-2 border border-emerald-900">Teacher's Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {studentMarks.map((m, idx) => {
                    const rawTotal = m.totalScore ?? m.score;
                    const gradeInfo = calculateGradeForClass(rawTotal, currentReportStudent?.className, m.specialStatus);

                    return (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}>
                        <td className="py-1.5 px-2.5 print:py-1 print:px-2 font-bold text-slate-900 border border-slate-200">{m.subject || m.subjectName}</td>
                        <td className="py-1.5 px-2.5 print:py-1 print:px-2 text-center font-black font-mono text-emerald-950 border border-slate-200">
                          {m.specialStatus === 'IC' ? 'IC' : m.specialStatus === 'Audit' ? 'AUDIT' : `${rawTotal}%`}
                        </td>
                        
                        {isStudentLowerPrimary ? (
                          <td className="py-1.5 px-2.5 print:py-1 print:px-2 text-center font-black border border-slate-200">
                            <span className={`px-2 py-0.5 rounded text-[10px] print:text-[8pt] font-black border ${gradeInfo.badgeClass}`}>
                              {gradeInfo.position || gradeInfo.grade}
                            </span>
                          </td>
                        ) : (
                          <td className="py-1.5 px-2.5 print:py-1 print:px-2 text-center font-black border border-slate-200">
                            <span className={`px-2 py-0.5 rounded text-[10px] print:text-[8pt] font-black border ${gradeInfo.badgeClass}`}>
                              {gradeInfo.grade}
                            </span>
                          </td>
                        )}

                        <td className="py-1.5 px-2.5 print:py-1 print:px-2 text-center font-bold text-slate-900 border border-slate-200 text-[10.5px] print:text-[8pt]">
                          {gradeInfo.interpretation}
                        </td>
                        <td className="py-1.5 px-2.5 print:py-1 print:px-2 text-slate-600 border border-slate-200 italic text-[10.5px] print:text-[8pt]">
                          {m.remarks || m.remark || gradeInfo.interpretation}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-emerald-50 font-extrabold text-emerald-950 border-t-2 border-emerald-900">
                    <td className="py-2 px-2.5 print:py-1 print:px-2 border border-slate-300 uppercase text-[10px]">
                      Total Raw Score ({studentMarks.length} Subjects)
                    </td>
                    <td className="py-2 px-2.5 print:py-1 print:px-2 text-center font-mono font-black border border-slate-300">
                      {reportStudentRanking.totalRawScore} / {reportStudentRanking.maxPossibleScore}
                    </td>
                    <td className="py-2 px-2.5 print:py-1 print:px-2 text-center border border-slate-300">
                      {reportStudentRanking.rank !== null ? reportStudentRanking.shortPositionLabel : '—'}
                    </td>
                    <td className="py-2 px-2.5 print:py-1 print:px-2 text-center border border-slate-300 font-mono">
                      Avg: {averagePercentage}%
                    </td>
                    <td className="py-2 px-2.5 print:py-1 print:px-2 border border-slate-300 text-[10.5px]">
                      Class Position: {reportStudentRanking.positionLabel}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            ) : (
              <div className="p-8 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
                <Award className="w-8 h-8 text-slate-300 mx-auto" />
                <h4 className="text-sm font-bold text-slate-800">No Report Card Marks Committed Yet for {currentReportStudent.firstName} {currentReportStudent.lastName}</h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Enter and commit subject scores in the Marks Entry & Score Sheet tab. Once committed, the official report card immediately appears here, on the Student Profile, and in the Parent Portal.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('marks-entry')}
                  className="mt-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold rounded-xl cursor-pointer print:hidden"
                >
                  Go to Marks Entry & Score Sheet
                </button>
              </div>
            )}

            {/* ============================================================= */}
            {/* 5. OFFICIAL GRADING CONVERSION SCHEME REFERENCE KEY (FOOTER) */}
            {/* ============================================================= */}
            {isStudentLowerPrimary ? (
              /* EXACT PRE-SCHOOL & LOWER PRIMARY GRADING SYSTEM */
              <div className="border border-slate-300 rounded-xl p-2.5 print:p-1.5 bg-white relative overflow-hidden space-y-1 print:space-y-0.5 shrink-0 print:my-1">
                <div className="text-center pb-0.5 border-b border-slate-200">
                  <h4 className="font-extrabold text-[10px] print:text-[8pt] text-emerald-950 uppercase tracking-wide font-['Outfit']">
                    GRACE WHITE DOVE SCHOOL COMPLEX • PRE-SCHOOL & LOWER PRIMARY GRADING SYSTEM
                  </h4>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 print:gap-1 text-[9px] print:text-[7.5pt]">
                  {LOWER_PRIMARY_GRADING_SCHEME.map((row, idx) => (
                    <div key={idx} className="bg-slate-50 p-1.5 print:p-1 rounded border border-slate-200 text-center">
                      <span className="font-mono font-bold text-slate-800 block">{row.scoreRangeLabel}</span>
                      <span className="font-black text-emerald-950 block text-[10px] print:text-[8pt]">{row.position}</span>
                      <span className="text-slate-500 text-[8.5px] print:text-[7pt] block">{row.interpretation}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* JHS & UPPER PRIMARY NUMERICAL CONVERSION REFERENCE */
              <div className="border border-slate-300 rounded-xl p-2.5 print:p-1.5 bg-slate-50/80 space-y-1 print:space-y-0.5 shrink-0 print:my-1">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-800" />
                  <span className="font-extrabold text-[10px] print:text-[8pt] text-emerald-950 uppercase tracking-wider font-['Outfit']">
                    Upper Primary & JHS Official Numerical Grading System (Basic 4 to JHS 3)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-1.5 print:gap-1 text-[9px] print:text-[7.5pt]">
                  {JHS_GRADING_SCHEME.map((tier, idx) => (
                    <div key={idx} className="bg-white p-1.5 print:p-1 rounded border border-slate-200 text-center">
                      <span className="font-bold text-slate-900 block font-mono">{tier.scoreRangeLabel}</span>
                      <span className="font-black text-[11px] print:text-[8.5pt] text-emerald-900 block font-mono">Grade {tier.grade}</span>
                      <span className="text-slate-500 text-[8.5px] print:text-[7pt] block">{tier.interpretation}</span>
                    </div>
                  ))}
                </div>

                <div className="bg-white p-1.5 print:p-1 rounded border border-slate-200 text-[9px] print:text-[7.5pt] text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div><strong className="text-slate-900">Audit:</strong> Audited coursework without numerical grade.</div>
                  <div><strong className="text-slate-900">Incomplete (IC):</strong> Missing one or more assessment components.</div>
                </div>
              </div>
            )}

            {/* 6. Qualitative Appraisal, Signatures & Stamp */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:gap-2 pt-1 print:pt-0.5 shrink-0 print:my-1">
              <div className="border border-slate-300 rounded-xl p-3 print:p-1.5 space-y-1.5 print:space-y-0.5 bg-white text-xs print:text-[8pt]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-950 block text-[10px] print:text-[7.5pt] uppercase tracking-wider">
                    Class Teacher&apos;s General Appraisal ({formatTermLabel(currentTerm)}):
                  </span>
                  {appraisalSavedMsg && (
                    <span className="text-[10px] font-bold text-emerald-700 print:hidden">
                      {appraisalSavedMsg}
                    </span>
                  )}
                </div>

                {/* Printable / Saved Text */}
                <p className="text-slate-700 italic text-[10.5px] print:text-[7.5pt] leading-tight hidden print:block">
                  {appraisalDraft.trim() || currentReportAppraisal?.generalAppraisal || 'No general appraisal entered yet for this term.'}
                </p>

                {/* Interactive Manual Entry on Screen */}
                <div className="space-y-1.5 print:hidden">
                  <textarea
                    rows={3}
                    value={appraisalDraft}
                    onChange={(e) => setAppraisalDraft(e.target.value)}
                    placeholder={`Enter Class Teacher's General Appraisal for ${currentReportStudent.firstName} (${formatTermLabel(currentTerm)})...`}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">
                      {currentReportAppraisal?.generalAppraisal ? 'Saved to report card & parent portal' : 'Type appraisal and click Save'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        saveReportAppraisal({
                          studentId: currentReportStudent.id,
                          admissionNo: currentReportStudent.admissionNo,
                          studentName: `${currentReportStudent.firstName} ${currentReportStudent.lastName}`,
                          className: currentReportStudent.className,
                          term: currentTerm,
                          academicYear,
                          generalAppraisal: appraisalDraft.trim(),
                          teacherName: currentUser?.name || currentReportStudent.classTeacher
                        });
                        setAppraisalSavedMsg('Saved!');
                        setTimeout(() => setAppraisalSavedMsg(null), 3000);
                      }}
                      className="px-3 py-1 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-lg text-[10px] flex items-center gap-1 cursor-pointer shadow-2xs"
                    >
                      <CheckCircle className="w-3 h-3 text-amber-300" />
                      Save Appraisal
                    </button>
                  </div>
                </div>

                <div className="pt-1.5 print:pt-1 text-[10px] print:text-[7.5pt] text-slate-500 border-t border-slate-200 flex justify-between items-center">
                  <span>Class Teacher Signature</span>
                  <span className="font-mono text-slate-700 font-semibold">
                    ✓ {currentReportAppraisal?.teacherName || currentReportStudent.classTeacher || '_________________'}
                  </span>
                </div>
              </div>

              <div className="border border-slate-300 rounded-xl p-3 print:p-1.5 space-y-1.5 print:space-y-0.5 bg-white text-xs print:text-[8pt]">
                <span className="font-bold text-emerald-950 block text-[10px] print:text-[7.5pt] uppercase tracking-wider">
                  Head of School Official Endorsement ({formatTermLabel(currentTerm)}):
                </span>
                <p className="text-slate-700 italic text-[10.5px] print:text-[7.5pt] leading-tight">
                  &ldquo;{getHeadOfSchoolEndorsementRemark(currentTerm, currentReportAppraisal, currentReportStudent.className)}&rdquo;
                </p>

                {/* Manual 3rd Term Single-Student Promotion Action on Report Card */}
                {isThirdTerm(currentTerm) && (isTeacher || isAdmin) && (
                  <div className="pt-1.5 border-t border-slate-100 space-y-1.5 print:hidden">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={reportPromoOutcome}
                        onChange={(e) => {
                          const val = e.target.value as 'Promoted' | 'Retained' | 'Graduated';
                          setReportPromoOutcome(val);
                          if (val === 'Graduated') setReportPromoTarget('Graduated (Alumni)');
                        }}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-800"
                      >
                        <option value="Promoted">Promote to:</option>
                        <option value="Retained">Retain in Class</option>
                        <option value="Graduated">Graduate</option>
                      </select>
                      {reportPromoOutcome === 'Promoted' && (
                        <select
                          value={reportPromoTarget}
                          onChange={(e) => setReportPromoTarget(e.target.value)}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-800 max-w-[150px]"
                        >
                          {getPromotionTargetOptions(classes).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          promoteStudentsManual(
                            [currentReportStudent.id],
                            reportPromoOutcome === 'Promoted' ? reportPromoTarget : '',
                            reportPromoOutcome,
                            currentTerm
                          );
                          setReportPromoMsg(`Updated (${reportPromoOutcome})`);
                          setTimeout(() => setReportPromoMsg(null), 3500);
                        }}
                        className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-emerald-950 font-bold rounded-lg text-[10px] cursor-pointer"
                      >
                        Apply 3rd Term Decision
                      </button>
                      {reportPromoMsg && (
                        <span className="text-[10px] font-bold text-emerald-700">{reportPromoMsg}</span>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-1.5 print:pt-1 text-[10px] print:text-[7.5pt] text-slate-500 border-t border-slate-200 flex justify-between items-center">
                  <span>Headmistress: <strong>Diana Adu-Boahen (M.Ed)</strong></span>
                  <span className="font-bold text-amber-900">[OFFICIAL SEAL AFFIXED]</span>
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: EXAM SCHEDULES */}
      {/* ========================================================================= */}
      {activeTab === 'schedules' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {examSchedules.map((sch) => (
            <div key={sch.id} className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">{sch.subject} Paper</h3>
                  <span className="text-xs text-emerald-700 font-semibold">{sch.className}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-2 py-0.5 rounded">
                    Max Marks: {sch.maxMarks || 100}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Are you sure you want to remove the exam paper schedule for ${sch.subject} (${sch.className})?`)) {
                          deleteExam(sch.id);
                        }
                      }}
                      className="p-1 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-700 transition-colors cursor-pointer"
                      title="Delete Examination Paper Schedule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Date:</span>
                  <span className="font-bold font-mono">{sch.date}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Time:</span>
                  <span className="font-bold">{sch.startTime} - {sch.endTime}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Examination Hall:</span>
                  <span className="font-semibold text-emerald-800">{sch.room}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: OFFICIAL GRADING SCHEMES DEDICATED REFERENCE TAB */}
      {/* ========================================================================= */}
      {activeTab === 'grading-scheme' && (
        <div className="space-y-6 max-w-4xl mx-auto">
          {/* Navigation Sub-Tabs */}
          <div className="flex justify-center">
            <div className="inline-flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200 gap-2">
              <button
                onClick={() => setActiveSchemeTab('lower-primary')}
                className={`px-4 py-2 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                  activeSchemeTab === 'lower-primary'
                    ? 'bg-emerald-950 text-amber-300 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pre-School & Lower Primary (Nursery to Basic 3)
              </button>
              <button
                onClick={() => setActiveSchemeTab('jhs-upper')}
                className={`px-4 py-2 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                  activeSchemeTab === 'jhs-upper'
                    ? 'bg-emerald-950 text-amber-300 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                JHS & Upper Primary (Basic 4 to JHS 3)
              </button>
            </div>
          </div>

          {activeSchemeTab === 'lower-primary' ? (
            /* PRE-SCHOOL & LOWER PRIMARY FULL REFERENCE (EXACT FROM UPLOADED IMAGE) */
            <div className="bg-white rounded-3xl border-2 border-slate-300 p-8 shadow-sm space-y-6 relative overflow-hidden">
              {/* Decorative Watermark */}
              <div className="absolute inset-0 flex items-center justify-center opacity-5 pointer-events-none">
                <div className="text-center font-black text-emerald-950">
                  <span className="text-8xl block font-['Outfit']">GRACE WHITE DOVE</span>
                  <span className="text-5xl block">SCHOOL COMPLEX</span>
                  <span className="text-2xl block tracking-widest mt-3">GRACE AND GLORY OUR GOAL</span>
                </div>
              </div>

              <div className="text-center border-b border-slate-200 pb-5">
                <h2 className="text-xl font-bold text-slate-900 uppercase font-['Outfit'] tracking-wide">
                  GRACE WHITE DOVE SCHOOL COMPLEX
                </h2>
                <h3 className="text-lg font-black text-emerald-950 uppercase tracking-tight mt-1">
                  GRADING SYSTEM FOR PRE-SCHOOL & LOWER PRIMARY
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Applicable to Creche, Nursery 1, Nursery 2, KG 1, KG 2, Primary 1 (Class 1), Primary 2 (Class 2), and Primary 3 (Class 3).
                </p>
              </div>

              <div className="overflow-hidden border border-slate-300 rounded-2xl shadow-xs">
                <table className="w-full text-center text-xs border-collapse">
                  <thead className="bg-slate-100 text-slate-900 font-extrabold uppercase text-[11px] border-b border-slate-300">
                    <tr>
                      <th className="py-3.5 px-6 border-r border-slate-200">MARKS (%)</th>
                      <th className="py-3.5 px-6 border-r border-slate-200">POSITION</th>
                      <th className="py-3.5 px-6">INTERPRETATION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-semibold text-slate-800">
                    {LOWER_PRIMARY_GRADING_SCHEME.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80 hover:bg-slate-100/60'}>
                        <td className="py-3 px-6 border-r border-slate-200 font-mono font-bold text-slate-900 text-sm">
                          {row.scoreRangeLabel}
                        </td>
                        <td className="py-3 px-6 border-r border-slate-200 font-black text-emerald-950 text-sm">
                          <span className={`inline-block px-3 py-1 rounded-lg border ${row.badgeClass}`}>
                            {row.position}
                          </span>
                        </td>
                        <td className="py-3 px-6 font-bold text-slate-900 text-xs tracking-wide">
                          {row.interpretation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 flex items-start gap-3">
                <Info className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold font-['Outfit']">Pre-School & Lower Primary Assessment Note</h4>
                  <p className="mt-1 text-slate-700 leading-relaxed">
                    Under the Grace White Dove School Complex Pre-School & Lower Primary framework, academic appraisals emphasize continuous mastery, foundational literacy, numeracy proficiency, and creative development rather than letter grades.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* JHS & UPPER PRIMARY REFERENCE */
            <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-sm space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h3 className="text-xl font-black text-emerald-950 font-['Outfit']">
                  Upper Primary & JHS Official Numerical Grading System
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Applicable to Primary 4, Primary 5, Primary 6, JHS 1, JHS 2, and JHS 3:
                </p>
              </div>

              <div className="overflow-hidden border border-slate-300 rounded-2xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-emerald-950 text-white font-bold uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-4">Raw Score</th>
                      <th className="py-3 px-4 text-center">Grade (1 – 8)</th>
                      <th className="py-3 px-4">Interpretation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {JHS_GRADING_SCHEME.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">{row.scoreRangeLabel}</td>
                        <td className="py-3 px-4 text-center font-black">
                          <span className={`px-3 py-1 rounded text-xs border font-bold ${row.badgeClass}`}>
                            Grade {row.grade}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{row.interpretation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3 text-xs">
                <h4 className="font-bold text-slate-900 font-['Outfit'] text-sm">Other Assessment Statuses:</h4>
                <div className="space-y-2 text-slate-700">
                  <div className="p-3 bg-white rounded-xl border border-slate-200">
                    <span className="font-bold text-emerald-950 block">Audit</span>
                    <p className="text-slate-600 text-xs">Audited coursework without numerical grade.</p>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-200">
                    <span className="font-bold text-emerald-950 block">Incomplete (IC)</span>
                    <p className="text-slate-600 text-xs">
                      A student is graded IC when he/she misses one or more components of the assessment.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
