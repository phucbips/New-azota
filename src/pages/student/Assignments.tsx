import React, { useState, useEffect, useMemo, useDeferredValue, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useStudentData } from '../../contexts/StudentDataContext';
import { Assignment } from '../../types';
import {
  BookOpen,
  ChevronRight,
  AlertCircle,
  Clock,
  ArrowLeft,
  Maximize,
  Minimize,
  RectangleHorizontal,
  Square,
  Search,
  Filter,
  GraduationCap,
  X,
  ArrowUpDown,
  FileText,
  RotateCw,
  Loader2,
} from 'lucide-react';
import { formatDate, safeString } from '../../lib/formatters';
import { StudentSupportWidget } from '../../components/student/StudentSupportWidget';
import { SmartExamPlayer } from '../../components/student/SmartExamPlayer';
import { Skeleton } from '../../components/shared/Skeleton';

export const StudentAssignments: React.FC = () => {
  const { user } = useAuth();
  const {
    ownedCourses: activeEnrolledCourses,
    studentAssignments: assignments,
    coursesLoading,
    assignmentsLoading,
  } = useStudentData();

  const [searchParams, setSearchParams] = useSearchParams();
  const urlSearchQuery = searchParams.get('q') || '';
  const urlCourseId = searchParams.get('courseId') || 'all';
  const urlAssignmentId = searchParams.get('assignmentId') || '';

  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);

  // Filter States
  const [localSearch, setLocalSearch] = useState(urlSearchQuery);
  const deferredSearch = useDeferredValue(localSearch);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(urlCourseId);
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedGrade, setSelectedGrade] = useState<'all' | '10' | '11' | '12'>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'title'>('newest');

  // Sync URL query params if changed externally
  useEffect(() => {
    setLocalSearch(urlSearchQuery);
  }, [urlSearchQuery]);

  useEffect(() => {
    if (urlCourseId && urlCourseId !== 'all') {
      setSelectedCourseId(urlCourseId);
    }
  }, [urlCourseId]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenContainerRef = React.useRef<HTMLDivElement>(null);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const [iframeLoading, setIframeLoading] = useState(false);
  const [iframeSlow, setIframeSlow] = useState(false);

  const [theaterMode, setTheaterMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('assignment_theater_mode') !== '0';
    } catch {
      return true;
    }
  });
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    } else if (typeof (mq as any).addListener === 'function') {
      (mq as any).addListener(onChange);
      return () => (mq as any).removeListener(onChange);
    }
  }, []);

  const toggleTheaterMode = () => {
    setTheaterMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('assignment_theater_mode', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Track iframe load state & surface a gentle slow-load notice without exposing the raw Azota URL
  const activeEmbedAssignmentId =
    selectedAssignment && selectedAssignment.type !== 'smart_exam' ? selectedAssignment.id : null;

  useEffect(() => {
    if (!activeEmbedAssignmentId) {
      setIframeLoading(false);
      setIframeSlow(false);
      return;
    }
    setIframeLoading(true);
    setIframeSlow(false);
    const slowTimer = setTimeout(() => {
      setIframeSlow(true);
    }, 5000);
    // Fallback hide overlay after 18s in case third-party frame blocks load event propagation
    const maxTimer = setTimeout(() => {
      setIframeLoading(false);
    }, 18000);
    return () => {
      clearTimeout(slowTimer);
      clearTimeout(maxTimer);
    };
  }, [activeEmbedAssignmentId, iframeReloadKey]);

  const handleIframeLoad = useCallback(() => {
    setIframeLoading(false);
    setIframeSlow(false);
  }, []);

  const handleReloadIframe = useCallback(() => {
    setIframeReloadKey((k) => k + 1);
  }, []);

  const isLoading = assignmentsLoading || coursesLoading;

  // Two-way sync between ?assignmentId=... and selectedAssignment so mobile Back gesture works naturally
  useEffect(() => {
    if (!urlAssignmentId) {
      if (selectedAssignment) {
        setSelectedAssignment(null);
      }
      return;
    }
    if (assignments.length > 0 && selectedAssignment?.id !== urlAssignmentId) {
      const target = assignments.find((a) => a.id === urlAssignmentId);
      if (target) {
        setSelectedAssignment(target);
      }
    }
  }, [urlAssignmentId, assignments, selectedAssignment]);

  const handleOpenAssignment = useCallback(
    (assignment: Assignment) => {
      setSelectedAssignment(assignment);
      if (assignment.id) {
        const next = new URLSearchParams(searchParams);
        next.set('assignmentId', assignment.id);
        setSearchParams(next);
      }
    },
    [searchParams, setSearchParams]
  );

  // Bài tập sau khi lọc theo Khóa học đang chọn (để tính số lượng cho Môn & Khối)
  const courseScopedAssignments = useMemo(() => {
    if (selectedCourseId === 'all') return assignments;
    const targetCourse = activeEnrolledCourses.find((c) => c.id === selectedCourseId);
    if (!targetCourse) return assignments;
    const courseAssignSet = new Set(targetCourse.assignmentIds || []);
    return assignments.filter((a) => a.id && courseAssignSet.has(a.id));
  }, [assignments, selectedCourseId, activeEnrolledCourses]);

  // Danh sách các môn học kèm số lượng
  const subjectStats = useMemo(() => {
    const map = new Map<string, number>();
    courseScopedAssignments.forEach((a) => {
      const subj = (a.subject || 'Chung').trim();
      map.set(subj, (map.get(subj) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
  }, [courseScopedAssignments]);

  // Số lượng theo Khối lớp (10, 11, 12)
  const gradeCounts = useMemo(() => {
    const counts = { all: courseScopedAssignments.length, '10': 0, '11': 0, '12': 0 };
    courseScopedAssignments.forEach((a) => {
      const g = String(a.gradeLevel || '').trim();
      if (g === '10') counts['10']++;
      else if (g === '11') counts['11']++;
      else if (g === '12') counts['12']++;
    });
    return counts;
  }, [courseScopedAssignments]);

  // Kết quả bài tập sau khi áp dụng toàn bộ bộ lọc & sắp xếp (dùng deferredSearch để gõ không khựng)
  const filteredAndSortedAssignments = useMemo(() => {
    const q = deferredSearch.toLowerCase().trim();

    const list = courseScopedAssignments.filter((assignment) => {
      if (selectedSubject !== 'all') {
        const subj = (assignment.subject || 'Chung').trim();
        if (subj !== selectedSubject) return false;
      }

      if (selectedGrade !== 'all') {
        if (String(assignment.gradeLevel || '').trim() !== selectedGrade) return false;
      }

      if (q) {
        const haystack = [
          assignment.title,
          assignment.topic,
          assignment.subject,
          assignment.description,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'title') {
        return safeString(a.title).localeCompare(safeString(b.title), 'vi');
      }
      const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return sortOrder === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [
    courseScopedAssignments,
    selectedSubject,
    selectedGrade,
    deferredSearch,
    sortOrder,
  ]);

  const hasActiveFilters =
    localSearch.trim() !== '' ||
    selectedCourseId !== 'all' ||
    selectedSubject !== 'all' ||
    selectedGrade !== 'all';

  const resetFilters = () => {
    setLocalSearch('');
    setSelectedCourseId('all');
    setSelectedSubject('all');
    setSelectedGrade('all');
    if (searchParams.has('q') || searchParams.has('courseId') || searchParams.has('assignmentId')) {
      setSearchParams({});
    }
  };

  const embedHtml = useMemo(() => {
    if (!selectedAssignment) return '';
    const embed = safeString(selectedAssignment.embedUrl);

    if (selectedAssignment.type === 'native_code') {
      if (embed.toLowerCase().includes('<html')) {
        if (!embed.toLowerCase().includes('name="viewport"')) {
          return embed.replace(
            /<head>/i,
            '<head>\n<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes">'
          );
        }
        return embed;
      } else {
        return `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes">
    <style>
        body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.5; padding: 1rem; margin: 0; color: #1e293b; }
        img { max-width: 100%; height: auto; }
        @media (max-width: 640px) { body { font-size: 16px; padding: 0.75rem; } }
        @media (min-width: 1024px) { body { font-size: 17px; padding: 1.5rem 2rem; } }
    </style>
</head>
<body>
${embed}
</body>
</html>`;
      }
    }

    if (!embed.startsWith('<iframe')) return embed;

    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(embed, 'text/html');
      const iframe = doc.querySelector('iframe');

      if (!iframe) return embed;

      iframe.setAttribute('allowfullscreen', 'true');
      iframe.setAttribute('webkitallowfullscreen', 'true');
      iframe.setAttribute('mozallowfullscreen', 'true');

      const existingAllow = iframe.getAttribute('allow') || '';
      const allowTokens = new Set(
        existingAllow
          .split(';')
          .map((token) => token.trim())
          .filter(Boolean)
      );
      allowTokens.add('fullscreen');
      iframe.setAttribute('allow', Array.from(allowTokens).join('; '));

      iframe.removeAttribute('width');
      iframe.removeAttribute('height');
      iframe.setAttribute('loading', 'eager');
      iframe.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
      iframe.classList.add('w-full', 'h-full');

      return iframe.outerHTML;
    } catch (error) {
      console.error('Failed to normalize embed iframe', error);
      return embed;
    }
  }, [selectedAssignment]);

  // Handle Detail View
  if (selectedAssignment) {
    const embed = embedHtml;
    const title = safeString(selectedAssignment.title);
    const topic = safeString(selectedAssignment.topic);
    const description = safeString(selectedAssignment.description || selectedAssignment.topic);
    const targetGrade = String(selectedAssignment.gradeLevel);
    const subjectTitle = safeString(selectedAssignment.subject || 'Chung');

    const isSmartExam = selectedAssignment.type === 'smart_exam';
    const theaterActive = theaterMode && isDesktop && !isSmartExam;

    const handleBackToList = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setSelectedAssignment(null);
      if (searchParams.has('assignmentId')) {
        const next = new URLSearchParams(searchParams);
        next.delete('assignmentId');
        setSearchParams(next);
      }
    };

    const handleEnterFullscreen = () => {
      setIsFullscreen(true);
      const el = fullscreenContainerRef.current as any;
      if (!el) return;
      const reqFs = el.requestFullscreen || el.webkitRequestFullscreen;
      if (typeof reqFs === 'function') {
        Promise.resolve(reqFs.call(el)).catch(() => {});
      }
    };

    const handleExitFullscreen = () => {
      const docAny = document as any;
      if (docAny.fullscreenElement || docAny.webkitFullscreenElement) {
        const exitFs = docAny.exitFullscreen || docAny.webkitExitFullscreen;
        if (typeof exitFs === 'function') {
          Promise.resolve(exitFs.call(document)).catch(() => {});
        }
      }
      setIsFullscreen(false);
    };

    const toolbarBtn =
      'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors';

    return (
      <>
        {!theaterActive && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleBackToList}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 -ml-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="truncate">
                Quay lại • {subjectTitle} (Khối {targetGrade}) {topic ? `• ${topic}` : ''}
              </span>
            </button>
          </div>
        )}

        {!theaterActive && (
          <div className="mb-4 flex flex-col justify-between gap-3 md:mb-5 md:flex-row md:items-end">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl md:text-3xl">
              {title}
            </h1>
          </div>
        )}

        <div
          className={
            theaterActive
              ? 'fixed inset-x-0 bottom-0 top-14 lg:left-60 z-10 flex flex-col bg-background animate-in fade-in duration-200 motion-reduce:animate-none'
              : isSmartExam
                ? 'relative flex min-h-[600px] flex-col rounded-xl border border-border bg-card p-3.5 sm:p-6 shadow-xs'
                : 'relative flex h-[calc(100dvh-10.5rem)] min-h-[520px] flex-col rounded-xl border border-border bg-card p-3 sm:p-5 shadow-xs md:h-[calc(100dvh-13rem)]'
          }
        >
          {!isSmartExam && (
            <div
              className={
                theaterActive
                  ? 'flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background px-4'
                  : 'mb-3 flex items-center justify-end gap-2'
              }
            >
              {theaterActive && (
                <button
                  type="button"
                  onClick={handleBackToList}
                  aria-label="Quay lại danh sách"
                  className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                  title="Quay lại danh sách"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              {theaterActive && (
                <div className="flex min-w-0 flex-1 items-baseline gap-2">
                  <h1 className="truncate text-sm font-semibold text-foreground" title={title}>
                    {title}
                  </h1>
                  <span className="hidden truncate text-xs text-muted-foreground lg:inline">
                    {subjectTitle} • Khối {targetGrade}
                    {topic ? ` • ${topic}` : ''}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={handleReloadIframe}
                className={toolbarBtn}
                title="Tải lại khung đề bài"
              >
                <RotateCw className={`h-3.5 w-3.5 ${iframeLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Tải lại đề</span>
              </button>
              {isDesktop && (
                <button
                  type="button"
                  onClick={toggleTheaterMode}
                  className={toolbarBtn}
                  title={theaterActive ? 'Thu về khung thường' : 'Chế độ rạp (mở rộng khung bài tập)'}
                >
                  {theaterActive ? (
                    <>
                      <Square className="h-3.5 w-3.5" />
                      Khung thường
                    </>
                  ) : (
                    <>
                      <RectangleHorizontal className="h-3.5 w-3.5" />
                      Chế độ rạp
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleEnterFullscreen}
                className={toolbarBtn}
                title="Toàn màn hình"
              >
                <Maximize className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Toàn màn hình</span>
              </button>
            </div>
          )}

          {!theaterActive && description && description !== topic && (
            <div className="mb-4">
              <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            </div>
          )}

          {isSmartExam ? (
            <SmartExamPlayer
              title={title}
              questions={selectedAssignment.questions || []}
              durationMin={Number(
                selectedAssignment.duration || selectedAssignment.timeLimit || 45
              )}
              shuffleQuestions={Boolean(selectedAssignment.shuffleQuestions)}
              shuffleOptions={Boolean(selectedAssignment.shuffleOptions)}
            />
          ) : (
            <div
              ref={fullscreenContainerRef}
              className={
                isFullscreen
                  ? 'fixed inset-0 z-[9999] h-[100dvh] w-screen overflow-hidden bg-card'
                  : `relative flex-1 w-full overflow-hidden bg-card ${
                      theaterActive ? '' : 'rounded-lg border border-border'
                    }`
              }
            >
              {isFullscreen && (
                <button
                  type="button"
                  onClick={handleExitFullscreen}
                  className="absolute right-3 top-3 z-20 flex min-h-10 items-center gap-2 rounded-full bg-foreground/85 px-3.5 py-2 text-sm font-medium text-background shadow-md transition-colors hover:bg-foreground"
                >
                  <Minimize className="h-4 w-4" />
                  Thu nhỏ
                </button>
              )}
              {iframeLoading && (
                <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-card/90 p-6 text-center">
                  <Loader2 className="h-7 w-7 animate-spin text-primary" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">Đang tải nội dung bài tập...</p>
                    {iframeSlow ? (
                      <p className="max-w-sm text-xs text-muted-foreground">
                        Hệ thống đề bài đang phản hồi chậm. Bạn có thể bấm nút{' '}
                        <span className="font-semibold text-foreground">Tải lại đề</span> ở góc trên
                        hoặc đợi thêm vài giây.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">Vui lòng đợi trong giây lát.</p>
                    )}
                  </div>
                </div>
              )}
              {selectedAssignment.type === 'native_code' ? (
                <iframe
                  key={`inline-${selectedAssignment.id}-${iframeReloadKey}`}
                  srcDoc={embed}
                  onLoad={handleIframeLoad}
                  className="absolute inset-0 h-full w-full border-none"
                  title={title}
                  sandbox="allow-scripts allow-modals allow-forms allow-popups allow-same-origin"
                />
              ) : selectedAssignment.type === 'video' ? (
                <div className="absolute inset-0 flex h-full w-full items-center justify-center bg-black">
                  <iframe
                    key={`video-${selectedAssignment.id}-${iframeReloadKey}`}
                    src={selectedAssignment.embedUrl
                      .replace('watch?v=', 'embed/')
                      .replace('youtu.be/', 'youtube.com/embed/')}
                    onLoad={handleIframeLoad}
                    className={
                      theaterActive || isFullscreen
                        ? 'h-full w-full'
                        : 'aspect-video h-full max-h-[600px] w-full max-w-4xl'
                    }
                    title={title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : embed.startsWith('<iframe') ? (
                <div
                  key={`embed-html-${selectedAssignment.id}-${iframeReloadKey}`}
                  onLoadCapture={handleIframeLoad}
                  dangerouslySetInnerHTML={{ __html: embed }}
                  className="absolute inset-0 h-full w-full [&>iframe]:h-full [&>iframe]:w-full [&>iframe]:border-0"
                />
              ) : (
                <iframe
                  key={`embed-url-${selectedAssignment.id}-${iframeReloadKey}`}
                  src={embed}
                  onLoad={handleIframeLoad}
                  referrerPolicy="no-referrer-when-downgrade"
                  loading="eager"
                  className="absolute inset-0 h-full w-full border-0"
                  title={title}
                  allow="fullscreen"
                  allowFullScreen
                />
              )}
            </div>
          )}
        </div>

        {!theaterActive && !isFullscreen && <StudentSupportWidget />}
      </>
    );
  }

  // Handle Missing Grade Level
  if (!user?.grade) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center text-center">
        <div className="mb-4 rounded-full bg-destructive/10 p-4">
          <AlertCircle className="h-8 w-8 text-destructive" />
        </div>
        <h2 className="mb-2 text-xl font-semibold text-foreground">Chưa cập nhật Khối lớp</h2>
        <p className="max-w-md text-muted-foreground">
          Vui lòng cập nhật khối lớp của bạn trong phần Hồ sơ hoặc liên hệ Admin để tiếp tục.
        </p>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col gap-5 sm:gap-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-2 md:flex-row md:items-end">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Bài tập của tôi
          </h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi tiến độ và luyện tập các bài học thuộc khóa học bạn đã đăng ký.
          </p>
        </div>
      </div>

      {/* Multi-dimensional Student Filter Panel */}
      {assignments.length > 0 && (
        <div className="space-y-3.5 rounded-xl border border-border bg-card p-4 shadow-xs">
          {/* Row 1: Search Input + Course Selector + Sort + Reset */}
          <div className="flex flex-col items-stretch justify-between gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                aria-label="Tìm bài tập theo tên, chủ đề, môn học"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Tìm bài tập theo tên, chủ đề, môn học..."
                className="h-10 md:h-9 w-full rounded-lg border border-input bg-background pl-10 pr-9 text-base md:text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/15"
              />
              {localSearch && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => setLocalSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeEnrolledCourses.length > 1 && (
                <div className="flex h-10 md:h-9 items-center gap-2 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/15">
                  <BookOpen className="h-4 w-4 shrink-0 text-primary" />
                  <select
                    aria-label="Lọc theo khóa học"
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(e.target.value)}
                    className="max-w-[220px] cursor-pointer truncate bg-transparent text-base md:text-sm font-medium text-foreground focus-visible:outline-none"
                  >
                    <option value="all">
                      Tất cả khóa học ({activeEnrolledCourses.length})
                    </option>
                    {activeEnrolledCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex h-10 md:h-9 items-center gap-1.5 rounded-lg border border-input bg-background px-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/15">
                <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <select
                  aria-label="Thứ tự sắp xếp bài tập"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="cursor-pointer bg-transparent text-base md:text-sm font-medium text-foreground focus-visible:outline-none"
                >
                  <option value="newest">Mới nhất</option>
                  <option value="oldest">Cũ nhất</option>
                  <option value="title">Tên A → Z</option>
                </select>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 md:h-9 items-center gap-1.5 rounded-lg bg-destructive/10 px-3 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/15"
                >
                  <X className="h-3.5 w-3.5" />
                  Xóa lọc
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Subject Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
            <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Filter className="h-3.5 w-3.5" /> Môn học:
            </span>
            <button
              type="button"
              onClick={() => setSelectedSubject('all')}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedSubject === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span>Tất cả môn</span>
              <span
                className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                  selectedSubject === 'all'
                    ? 'bg-primary-foreground/20 text-primary-foreground'
                    : 'bg-background text-muted-foreground'
                }`}
              >
                {courseScopedAssignments.length}
              </span>
            </button>

            {subjectStats.map(([subj, count]) => {
              const active = selectedSubject === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSelectedSubject(subj)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <span>{subj}</span>
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      active
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-background text-muted-foreground'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Row 3: Grade Filter */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
            <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <GraduationCap className="h-3.5 w-3.5" /> Khối lớp:
            </span>
            {(
              [
                { id: 'all', label: 'Tất cả khối', count: gradeCounts.all },
                { id: '10', label: 'Khối 10', count: gradeCounts['10'] },
                { id: '11', label: 'Khối 11', count: gradeCounts['11'] },
                { id: '12', label: 'Khối 12', count: gradeCounts['12'] },
              ] as const
            ).map((g) => {
              const active = selectedGrade === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGrade(g.id)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <span>{g.label}</span>
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      active
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-background text-muted-foreground'
                    }`}
                  >
                    {g.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-6">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : filteredAndSortedAssignments.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 pb-12 md:grid-cols-2 lg:grid-cols-3 sm:gap-5">
          {filteredAndSortedAssignments.map((assignment) => (
            <article
              key={assignment.id}
              className="content-auto group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/40"
            >
              {assignment.coverImageUrl ? (
                <div className="relative h-40 overflow-hidden border-b border-border bg-muted">
                  <img
                    src={assignment.coverImageUrl}
                    alt={safeString(assignment.title)}
                    width={640}
                    height={320}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute right-3 top-3">
                    <span className="flex items-center gap-1 rounded-md border border-border bg-background/95 px-2.5 py-1 text-xs font-medium text-foreground tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                      {formatDate(assignment.createdAt)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <FileText className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-foreground">
                      {assignment.subject || 'Chung'} · Khối {assignment.gradeLevel}
                    </span>
                  </div>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                    <Clock className="h-3 w-3" />
                    {formatDate(assignment.createdAt)}
                  </span>
                </div>
              )}

              <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    {assignment.coverImageUrl ? (
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                        {assignment.subject || 'Chung'} · Khối {assignment.gradeLevel}
                      </span>
                    ) : null}
                    {assignment.type === 'smart_exam' && (
                      <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Đề thi thông minh
                      </span>
                    )}
                  </div>
                  <h2 className="line-clamp-2 text-base font-semibold leading-snug text-foreground transition-colors group-hover:text-primary">
                    <button
                      type="button"
                      onClick={() => handleOpenAssignment(assignment)}
                      className="text-left focus-visible:outline-none focus-visible:underline"
                    >
                      {safeString(assignment.title)}
                    </button>
                  </h2>
                  {assignment.topic && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {safeString(assignment.topic)}
                    </p>
                  )}
                  {assignment.description && assignment.description !== assignment.topic && (
                    <p className="mt-1 line-clamp-1 text-xs text-muted-foreground/80">
                      {safeString(assignment.description)}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenAssignment(assignment)}
                  className="mt-auto flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Vào làm bài
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : assignments.length > 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card p-6 py-16 text-center">
          <Search className="mb-3 h-10 w-10 text-muted-foreground/40" />
          <h2 className="mb-1 text-lg font-semibold text-foreground">
            Không tìm thấy bài tập phù hợp
          </h2>
          <p className="mx-auto mb-4 max-w-md text-sm text-muted-foreground">
            Không có bài tập nào khớp với bộ lọc hiện tại của bạn.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Xóa bộ lọc để xem tất cả
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card p-6 py-16 text-center">
          <div className="mb-5 rounded-full bg-primary/10 p-5">
            <BookOpen className="h-12 w-12 text-primary" />
          </div>
          <h2 className="mb-2 text-xl font-semibold text-foreground">Bạn chưa có bài tập nào</h2>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            Bạn chưa được cấp quyền truy cập khóa học nào. Vui lòng đăng ký khóa học hoặc liên hệ
            Admin để được hỗ trợ.
          </p>
        </div>
      )}

      <StudentSupportWidget />
    </div>
  );
};
