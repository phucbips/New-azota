import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { Course, courseService } from '../services/course.service';
import { Order, orderService, hasPayOSAttempt } from '../services/order.service';
import { assignmentService } from '../services/assignment.service';
import { Assignment } from '../types';

interface StudentDataContextValue {
  courses: Course[];
  activeCourses: Course[];
  orders: Order[];
  allAssignments: Assignment[];
  ownedCourses: Course[];
  studentAssignments: Assignment[];
  coursesLoading: boolean;
  ordersLoading: boolean;
  assignmentsLoading: boolean;
}

const StudentDataContext = createContext<StudentDataContextValue | undefined>(undefined);

/**
 * Keeps a single warm set of Firestore listeners across all /student/* pages
 * so switching between Tổng quan, Bài tập, Khóa học, and Giỏ hàng renders in 0ms
 * without tearing down sockets or flashing loading skeletons.
 */
export const StudentDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [allAssignments, setAllAssignments] = useState<Assignment[]>([]);

  const [coursesLoading, setCoursesLoading] = useState<boolean>(true);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(true);
  const [assignmentsLoading, setAssignmentsLoading] = useState<boolean>(true);

  const verifiedPayOSOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!user?.uid) {
      setCoursesLoading(false);
      setOrdersLoading(false);
      setAssignmentsLoading(false);
      return;
    }

    const unsubCourses = courseService.subscribeToCourses((data) => {
      setCourses(data);
      setCoursesLoading(false);
    });

    const unsubOrders = orderService.subscribeToUserOrders(user.uid, (data) => {
      setOrders(data);
      setOrdersLoading(false);
    });

    const unsubAssignments = assignmentService.subscribeToAllAssignments(
      (data) => {
        setAllAssignments(data);
        setAssignmentsLoading(false);
      },
      () => {
        setAssignmentsLoading(false);
      }
    );

    return () => {
      unsubCourses();
      unsubOrders();
      unsubAssignments();
    };
  }, [user?.uid]);

  // Reconcile pending PayOS orders once per session
  useEffect(() => {
    if (!user?.uid || orders.length === 0) return;
    orders
      .filter(
        (o) =>
          (o.status === 'pending' || o.status === 'pay_later') &&
          Number(o.amount || 0) > 0 &&
          hasPayOSAttempt(o) &&
          !verifiedPayOSOrderIdsRef.current.has(o.id)
      )
      .forEach((ord) => {
        verifiedPayOSOrderIdsRef.current.add(ord.id);
        orderService.verifyOrderWithPayOS(ord).catch(() => {});
      });
  }, [user?.uid, orders]);

  const activeCourses = useMemo(() => courses.filter((c) => c.isActive), [courses]);

  const ownedCourses = useMemo(() => {
    if (!user) return [];
    const enrolledSet = new Set<string>(user.enrolledCourses || []);
    orders
      .filter((o) => o.status === 'paid' || o.status === 'pay_later')
      .forEach((o) => {
        if (o.courseId) enrolledSet.add(o.courseId);
        if (Array.isArray(o.items)) {
          o.items.forEach((i) => {
            if (i.courseId) enrolledSet.add(i.courseId);
          });
        }
      });
    return courses.filter((c) => enrolledSet.has(c.id));
  }, [user, courses, orders]);

  const studentAssignments = useMemo(() => {
    const allowedIds = new Set<string>();
    ownedCourses.forEach((c) => {
      (c.assignmentIds || []).forEach((id) => allowedIds.add(id));
    });
    return allAssignments.filter((a) => a.id && allowedIds.has(a.id));
  }, [ownedCourses, allAssignments]);

  const value = useMemo<StudentDataContextValue>(
    () => ({
      courses,
      activeCourses,
      orders,
      allAssignments,
      ownedCourses,
      studentAssignments,
      coursesLoading,
      ordersLoading,
      assignmentsLoading,
    }),
    [
      courses,
      activeCourses,
      orders,
      allAssignments,
      ownedCourses,
      studentAssignments,
      coursesLoading,
      ordersLoading,
      assignmentsLoading,
    ]
  );

  return <StudentDataContext.Provider value={value}>{children}</StudentDataContext.Provider>;
};

export function useStudentData(): StudentDataContextValue {
  const ctx = useContext(StudentDataContext);
  if (!ctx) {
    throw new Error('useStudentData must be used inside StudentDataProvider');
  }
  return ctx;
}
