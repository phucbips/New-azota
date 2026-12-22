import React, { useState, useMemo, useDeferredValue } from 'react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Course } from '../../services/course.service';
import { orderService } from '../../services/order.service';
import { useAuth } from '../../hooks/useAuth';
import { useCart } from '../../contexts/CartContext';
import { useStudentData } from '../../contexts/StudentDataContext';
import { BookOpen, Tag, ShoppingCart, Loader2, CheckCircle, Search, Filter, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';

export const StudentCourses: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { activeCourses: courses, orders, coursesLoading: loading } = useStudentData();
  const [purchasing, setPurchasing] = useState<string | null>(null);

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [courseFilter, setCourseFilter] = useState<'all' | 'owned' | 'unowned' | 'free'>('all');

  const { addToCart, cartItems } = useCart();

  const handlePurchaseClick = (course: Course) => {
    if (course.price === 0) {
      handleConfirmPurchase(course, 'bank_transfer', 'paid');
    } else {
      addToCart(course);
      toast.success('Đã thêm khóa học vào giỏ hàng!');
    }
  };

  const handleConfirmPurchase = async (
    course: Course,
    method: 'bank_transfer' | 'cash',
    initialStatus: 'pending' | 'paid' = 'pending'
  ) => {
    if (!user) return;
    setPurchasing(course.id);
    try {
      const items = [
        { courseId: course.id, courseTitle: course.title, price: course.price },
      ];

      const orderId = await orderService.createOrder({
        userId: user.uid,
        userEmail: user.email,
        userName: user.displayName || 'Student',
        items,
        amount: course.price,
        originalAmount: course.price,
        status: initialStatus,
        paymentMethod: method,
      });

      if (initialStatus === 'paid') {
        toast.success('Đăng ký khóa học thành công!');
      } else {
        if (method === 'bank_transfer') {
          navigate(`/student/payment?orderId=${orderId}`);
        } else {
          toast.success(
            'Đã ghi nhận yêu cầu. Admin sẽ liên hệ và duyệt sau khi bạn thanh toán tiền mặt.'
          );
        }
      }
    } catch (err) {
      toast.error('Có lỗi xảy ra khi đặt mua.');
      console.error(err);
    } finally {
      setPurchasing(null);
    }
  };

  const enrolledSet = useMemo(
    () => new Set(user?.enrolledCourses || []),
    [user?.enrolledCourses]
  );

  const courseStatusMap = useMemo(() => {
    const map = new Map<string, 'paid' | 'pending' | 'unpurchased'>();
    courses.forEach((c) => {
      if (enrolledSet.has(c.id)) {
        map.set(c.id, 'paid');
        return;
      }
      const matchingOrders = orders.filter(
        (o) =>
          o.courseId === c.id ||
          (Array.isArray(o.items) && o.items.some((i) => i.courseId === c.id))
      );
      if (matchingOrders.some((o) => o.status === 'paid' || o.status === 'pay_later')) {
        map.set(c.id, 'paid');
      } else if (matchingOrders.some((o) => o.status === 'pending')) {
        map.set(c.id, 'pending');
      } else {
        map.set(c.id, 'unpurchased');
      }
    });
    return map;
  }, [courses, enrolledSet, orders]);

  const filterCounts = useMemo(() => {
    let owned = 0;
    let unowned = 0;
    let free = 0;

    courses.forEach((c) => {
      const st = courseStatusMap.get(c.id) || 'unpurchased';
      if (st === 'paid') owned++;
      else unowned++;
      if (c.price === 0) free++;
    });

    return { all: courses.length, owned, unowned, free };
  }, [courses, courseStatusMap]);

  const filteredCourses = useMemo(() => {
    const q = deferredSearch.toLowerCase().trim();
    return courses.filter((c) => {
      const st = courseStatusMap.get(c.id) || 'unpurchased';
      if (courseFilter === 'owned' && st !== 'paid') return false;
      if (courseFilter === 'unowned' && st === 'paid') return false;
      if (courseFilter === 'free' && c.price !== 0) return false;

      if (q) {
        const hay = `${c.title || ''} ${c.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [courses, courseFilter, deferredSearch, courseStatusMap]);

  if (loading && courses.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 sm:gap-6 pb-10">
      <PageHeader
        title="Danh sách Khóa học"
        subtitle="Khám phá, lọc nhanh khóa học đã sở hữu hoặc đăng ký khóa học mới."
      />

      {/* Course Filter Bar */}
      {courses.length > 0 && (
        <div className="flex flex-col items-stretch justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs md:flex-row md:items-center">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 flex items-center gap-1 text-xs font-semibold text-muted-foreground">
              <Filter className="h-3.5 w-3.5" /> Bộ lọc:
            </span>
            {(
              [
                { id: 'all', label: 'Tất cả khóa học', count: filterCounts.all },
                { id: 'owned', label: 'Đã sở hữu', count: filterCounts.owned },
                { id: 'unowned', label: 'Chưa đăng ký', count: filterCounts.unowned },
                { id: 'free', label: 'Miễn phí', count: filterCounts.free },
              ] as const
            ).map((tab) => {
              const active = courseFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCourseFilter(tab.id)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      active
                        ? 'bg-primary-foreground/20 text-primary-foreground'
                        : 'bg-background text-muted-foreground'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              aria-label="Tìm tên khóa học"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên khóa học..."
              className="h-10 md:h-9 w-full rounded-lg border border-input bg-background pl-9 pr-8 text-base md:text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors focus:border-ring focus:outline-none focus:ring-[3px] focus:ring-ring/15"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {filteredCourses.map((course) => {
          const status = courseStatusMap.get(course.id) || 'unpurchased';
          const pendingOrder = orders.find(
            (o) =>
              o.status === 'pending' &&
              (o.courseId === course.id ||
                (Array.isArray(o.items) &&
                  o.items.some((i) => i.courseId === course.id)))
          );

          return (
            <div
              key={course.id}
              className="content-auto group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/40"
            >
              <div className="relative aspect-video w-full bg-muted border-b border-border">
                {course.imageUrl ? (
                  <img
                    src={course.imageUrl}
                    alt={course.title}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <BookOpen className="h-12 w-12 opacity-20" />
                  </div>
                )}
                {status === 'paid' && (
                  <div className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-success px-3 py-1 text-xs font-semibold text-success-foreground">
                    <CheckCircle className="h-3.5 w-3.5" /> Đã sở hữu
                  </div>
                )}
                {status === 'pending' && (
                  <div className="absolute left-3 top-3 rounded-full bg-warning px-3 py-1 text-xs font-semibold text-warning-foreground">
                    Chờ thanh toán
                  </div>
                )}
              </div>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="line-clamp-2 text-base sm:text-lg font-semibold text-card-foreground">
                  {course.title}
                </h3>
                <p className="mt-1.5 line-clamp-3 text-sm text-muted-foreground">
                  {course.description}
                </p>

                <div className="mt-4 flex items-center gap-4 rounded-lg bg-muted/40 p-3 text-sm font-medium text-muted-foreground">
                  <div className="flex items-center gap-1.5 tabular-nums">
                    <BookOpen className="h-4 w-4 text-primary" />{' '}
                    {(course.assignmentIds || []).length} Bài học
                  </div>
                  <div className="flex items-center gap-1.5 tabular-nums">
                    <Tag className="h-4 w-4 text-success" />
                    {course.price > 0
                      ? new Intl.NumberFormat('vi-VN', {
                          style: 'currency',
                          currency: 'VND',
                        }).format(course.price)
                      : 'Miễn phí'}
                  </div>
                </div>

                <div className="mt-auto pt-4">
                  {status === 'paid' ? (
                    <Link
                      to={`/student/assignments?courseId=${course.id}`}
                      className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-success/20 bg-success/10 py-2.5 text-sm font-semibold text-success transition-colors hover:bg-success/15"
                    >
                      <CheckCircle className="h-4 w-4" />
                      Vào học ngay
                    </Link>
                  ) : status === 'pending' && pendingOrder ? (
                    <Link
                      to={`/student/payment?orderId=${pendingOrder.id}`}
                      className="flex min-h-10 w-full items-center justify-center rounded-lg bg-warning py-2.5 text-sm font-semibold text-warning-foreground transition-colors hover:bg-warning/90"
                    >
                      Tiếp tục thanh toán
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePurchaseClick(course)}
                      disabled={purchasing === course.id}
                      className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                    >
                      {purchasing === course.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShoppingCart className="h-4 w-4" />
                      )}
                      {course.price === 0
                        ? 'Nhận khóa học'
                        : cartItems.find((c) => c.id === course.id)
                          ? 'Đã thêm vào giỏ'
                          : 'Thêm vào giỏ hàng'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {filteredCourses.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-border bg-card py-16 text-center">
            <BookOpen className="mx-auto mb-3 h-12 w-12 text-muted-foreground/30" />
            <p className="text-base font-semibold text-foreground">
              {courses.length === 0
                ? 'Hiện tại chưa có khóa học nào.'
                : 'Không tìm thấy khóa học phù hợp với bộ lọc.'}
            </p>
            {courses.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCourseFilter('all');
                  setSearchQuery('');
                }}
                className="mt-3 min-h-9 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Xem tất cả khóa học
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentCourses;
