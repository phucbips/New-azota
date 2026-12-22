import { useState, useEffect } from "react";
import { BookOpen, Users, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Course, courseService } from "../../services/course.service";
import { Button } from "../ui/button";
import { Skeleton } from "../shared/Skeleton";

const TOP_COURSES_CACHE_KEY = "azota_landing_courses_v1";

type PopularCourse = Pick<
  Course,
  "id" | "title" | "price" | "imageUrl" | "assignmentIds" | "enrollmentCount"
> & {
  paidCount: number;
};

function readCachedPopularCourses(): PopularCourse[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(TOP_COURSES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const MenuSection = () => {
  const [courses, setCourses] = useState<PopularCourse[]>(() => readCachedPopularCourses());
  const [isFetching, setIsFetching] = useState<boolean>(() => readCachedPopularCourses().length === 0);

  useEffect(() => {
    let mounted = true;
    courseService
      .getActiveCourses()
      .then((activeCourses) => {
        if (!mounted) return;
        const coursesWithCount: PopularCourse[] = activeCourses.map((c) => ({
          id: c.id,
          title: c.title,
          price: c.price,
          imageUrl: c.imageUrl,
          assignmentIds: c.assignmentIds || [],
          enrollmentCount: c.enrollmentCount || 0,
          paidCount: c.enrollmentCount || 0,
        }));

        const topFour = coursesWithCount
          .sort((a, b) => b.paidCount - a.paidCount)
          .slice(0, 4);

        setCourses(topFour);
        setIsFetching(false);
        try {
          localStorage.setItem(TOP_COURSES_CACHE_KEY, JSON.stringify(topFour));
        } catch {
          // Ignore storage quota errors
        }
      })
      .catch(() => {
        if (mounted) setIsFetching(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (!isFetching && courses.length === 0) return null;

  return (
    <section className="border-b border-border bg-background py-16 md:py-24" id="courses">
      <div className="container mx-auto px-4">
        <div className="mb-10 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow mb-1.5">Thư viện</p>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Khóa học phổ biến
            </h2>
            <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">
              Lựa chọn khóa học phù hợp với mục tiêu học tập của bạn.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/courses">
              Xem tất cả
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {isFetching && courses.length === 0
            ? Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={`skeleton-${idx}`}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                >
                  <Skeleton className="aspect-[16/10] w-full rounded-none" />
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <Skeleton className="h-5 w-4/5" />
                    <Skeleton className="h-4 w-3/5" />
                    <div className="mt-auto pt-4">
                      <Skeleton className="h-4 w-full" />
                    </div>
                  </div>
                </div>
              ))
            : courses.map((course) => (
                <Link
                  key={course.id}
                  to="/courses"
                  className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-foreground/20"
                >
                  <div className="relative aspect-[16/10] overflow-hidden border-b border-border bg-muted">
                    {course.imageUrl ? (
                      <img
                        src={course.imageUrl}
                        alt={course.title}
                        width={640}
                        height={400}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <BookOpen className="h-8 w-8 opacity-40" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="line-clamp-2 text-base font-semibold text-foreground transition-colors group-hover:text-primary">
                      {course.title}
                    </h3>

                    <div className="mt-auto pt-4">
                      <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5 tabular-nums">
                          <Users className="h-3.5 w-3.5" />
                          {course.paidCount || 0} học viên
                        </span>
                        <span className="flex items-center gap-1.5 tabular-nums">
                          <BookOpen className="h-3.5 w-3.5" />
                          {course.assignmentIds?.length || 0} bài
                        </span>
                      </div>
                      <p className="mt-2.5 text-sm font-semibold text-foreground tabular-nums">
                        {course.price > 0
                          ? new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(course.price)
                          : "Miễn phí"}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
        </div>
      </div>
    </section>
  );
};

export default MenuSection;
