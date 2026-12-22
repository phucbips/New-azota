import React, { useMemo } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useStudentData } from '../../contexts/StudentDataContext';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatCard } from '../../components/ui/StatCard';
import { BookOpen, GraduationCap, FileText, ArrowRight, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StudentSupportWidget } from '../../components/student/StudentSupportWidget';
import { AnnouncementFeed } from '../../components/student/AnnouncementFeed';
import { formatDate, safeString } from '../../lib/formatters';

export const StudentHome: React.FC = () => {
  const { user } = useAuth();
  const { ownedCourses, studentAssignments } = useStudentData();

  const recentAssignments = useMemo(() => {
    return [...studentAssignments]
      .sort((a, b) => {
        const tA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tB - tA;
      })
      .slice(0, 3);
  }, [studentAssignments]);

  const firstName = user?.displayName?.split(' ')[0] || 'Học sinh';

  return (
    <div className="relative min-h-[80vh] space-y-6">
      <PageHeader
        title={`Xin chào, ${firstName}!`}
        description="Theo dõi tiến độ học tập, khóa học đã đăng ký và bắt đầu luyện đề ngay."
      />

      {/* Task-First Section: Immediate 1-thumb reach to newest assignments on mobile & PC */}
      {recentAssignments.length > 0 ? (
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Bài tập làm ngay
              </h2>
              <p className="text-xs text-muted-foreground">
                Chọn đề mới nhất để bắt đầu luyện tập
              </p>
            </div>
            <Link
              to="/student/assignments"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              Xem tất cả ({studentAssignments.length})
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {recentAssignments.map((a) => (
              <Link
                key={a.id}
                to={`/student/assignments?assignmentId=${a.id}`}
                className="group flex flex-col justify-between gap-3 rounded-xl border border-border bg-background p-4 transition-colors hover:border-primary/40"
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                      {a.subject || 'Chung'}
                    </span>
                    <span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                      <Clock className="h-3 w-3" />
                      {formatDate(a.createdAt)}
                    </span>
                  </div>
                  <h3 className="line-clamp-2 text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                    {safeString(a.title)}
                  </h3>
                  {a.topic && (
                    <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                      {safeString(a.topic)}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-xs font-semibold text-primary">
                  <span className="text-muted-foreground font-medium">Khối {a.gradeLevel}</span>
                  <span className="inline-flex items-center gap-1">
                    Làm bài ngay <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-xl bg-primary p-5 sm:p-6 text-primary-foreground shadow-xs">
          <div className="relative z-10 flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="mb-2 inline-flex items-center rounded-full bg-primary-foreground/15 px-2.5 py-1 text-xs font-medium">
                Góc học tập Khối {user?.grade || '--'}
              </div>
              <h2 className="mb-1 text-lg sm:text-xl font-semibold">
                Sẵn sàng bắt đầu lộ trình học tập?
              </h2>
              <p className="max-w-xl text-sm text-primary-foreground/85">
                Khám phá các khóa học phù hợp với khối lớp của bạn để mở khóa hệ thống bài tập và đề luyện trực tuyến.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Link
                to="/student/courses"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-background px-5 py-2.5 text-sm font-semibold text-primary shadow-xs transition-colors hover:bg-background/90"
              >
                <BookOpen className="h-4 w-4" />
                Khám phá khóa học
              </Link>
              <Link
                to="/student/assignments"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary-foreground/25 bg-primary-foreground/15 px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-foreground/25"
              >
                Vào mục Bài tập
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Real Student Metrics */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
        <StatCard
          title="Khối lớp hiện tại"
          value={user?.grade ? `Khối ${user.grade}` : 'Chưa chọn'}
          icon={<GraduationCap className="h-5 w-5 text-primary" />}
          trend="Đang theo học"
        />
        <StatCard
          title="Khóa học đã sở hữu"
          value={`${ownedCourses.length} khóa`}
          icon={<BookOpen className="h-5 w-5 text-success" />}
          trend={ownedCourses.length > 0 ? 'Đã kích hoạt' : 'Khám phá khóa học mới'}
        />
        <StatCard
          title="Bài tập của tôi"
          value={`${studentAssignments.length} bài`}
          icon={<FileText className="h-5 w-5 text-primary" />}
          trend="Sẵn sàng luyện tập"
        />
      </div>

      {/* Secondary Quick Navigation Bar when student already has assignments */}
      {recentAssignments.length > 0 && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center">
          <div className="text-sm">
            <span className="font-semibold text-foreground">
              Góc học tập Khối {user?.grade || '--'}:
            </span>{' '}
            <span className="text-muted-foreground">
              Bạn đang có {studentAssignments.length} bài tập thuộc {ownedCourses.length} khóa học đã kích hoạt.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/student/assignments"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Vào làm bài tập
            </Link>
            <Link
              to="/student/courses"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
            >
              Xem khóa học
            </Link>
          </div>
        </div>
      )}

      <AnnouncementFeed />

      <StudentSupportWidget />
    </div>
  );
};
