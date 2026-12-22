import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ThemeSettingsProvider } from './contexts/ThemeSettingsContext';
import { DashboardConfigProvider } from './contexts/DashboardConfigContext';
import { AppSettingsProvider } from './contexts/AppSettingsContext';
import { CartProvider } from './contexts/CartContext';
import { useAuth } from './hooks/useAuth';
import { LoginPage } from './components/auth/LoginPage';
import { Loading } from './components/shared/Loading';
import { PageTracker } from './components/shared/PageTracker';
import { RouteMiddleware } from './middleware/RouteMiddleware';
import { lazyWithRetry } from './lib/lazyWithRetry';
import './styles/globals.css';
import { Toaster } from 'sonner';

// Eager public entry for instant 0ms first paint on mobile & desktop
import { LandingPage } from './pages/public/Landing';

// Role-based code splitting with automatic retry against stale deployment chunks on iOS Safari / WebViews
const PublicCourses = lazyWithRetry(() =>
  import('./pages/public/PublicCourses').then((m) => ({ default: m.PublicCourses }))
);

// Student Portal bundle
const StudentLayout = lazyWithRetry(() =>
  import('./layouts/StudentLayout').then((m) => ({ default: m.StudentLayout }))
);
const StudentHome = lazyWithRetry(() =>
  import('./pages/student/Home').then((m) => ({ default: m.StudentHome }))
);
const StudentAssignments = lazyWithRetry(() =>
  import('./pages/student/Assignments').then((m) => ({ default: m.StudentAssignments }))
);
const StudentCourses = lazyWithRetry(() =>
  import('./pages/student/Courses').then((m) => ({ default: m.StudentCourses }))
);
const PaymentQR = lazyWithRetry(() =>
  import('./pages/student/PaymentQR').then((m) => ({ default: m.PaymentQR }))
);
const PaymentSuccess = lazyWithRetry(() =>
  import('./pages/student/PaymentSuccess').then((m) => ({ default: m.PaymentSuccess }))
);
const CartOrders = lazyWithRetry(() =>
  import('./pages/student/CartOrders').then((m) => ({ default: m.CartOrders }))
);
const StudentSettings = lazyWithRetry(() =>
  import('./pages/student/Settings').then((m) => ({ default: m.StudentSettings }))
);
const StudentProfile = lazyWithRetry(() =>
  import('./pages/student/Profile').then((m) => ({ default: m.StudentProfile }))
);

// Teacher Portal bundle
const TeacherLayout = lazyWithRetry(() =>
  import('./layouts/TeacherLayout').then((m) => ({ default: m.TeacherLayout }))
);
const TeacherOverview = lazyWithRetry(() =>
  import('./pages/teacher/Overview').then((m) => ({ default: m.TeacherOverview }))
);
const TeacherAssignments = lazyWithRetry(() =>
  import('./pages/teacher/Assignments').then((m) => ({ default: m.TeacherAssignments }))
);
const TeacherCourses = lazyWithRetry(() =>
  import('./pages/teacher/Courses').then((m) => ({ default: m.TeacherCourses }))
);
const TeacherSettings = lazyWithRetry(() =>
  import('./pages/teacher/Settings').then((m) => ({ default: m.TeacherSettings }))
);
const TeacherProfile = lazyWithRetry(() =>
  import('./pages/teacher/Profile').then((m) => ({ default: m.TeacherProfile }))
);

// Admin Portal bundle
const AdminLayout = lazyWithRetry(() =>
  import('./layouts/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);
const AdminOverview = lazyWithRetry(() =>
  import('./pages/admin/Overview').then((m) => ({ default: m.AdminOverview }))
);
const AdminUsers = lazyWithRetry(() =>
  import('./pages/admin/Users').then((m) => ({ default: m.AdminUsers }))
);
const AdminAssignments = lazyWithRetry(() =>
  import('./pages/admin/Assignments').then((m) => ({ default: m.AdminAssignments }))
);
const AdminCourses = lazyWithRetry(() =>
  import('./pages/admin/Courses').then((m) => ({ default: m.AdminCourses }))
);
const AdminOrders = lazyWithRetry(() =>
  import('./pages/admin/Orders').then((m) => ({ default: m.AdminOrders }))
);
const AdminVouchers = lazyWithRetry(() =>
  import('./pages/admin/Vouchers').then((m) => ({ default: m.AdminVouchers }))
);
const AdminCommunication = lazyWithRetry(() =>
  import('./pages/admin/Communication').then((m) => ({ default: m.AdminCommunication }))
);
const AdminAuditLogs = lazyWithRetry(() =>
  import('./pages/admin/AuditLogs').then((m) => ({ default: m.AuditLogs }))
);
const AdminSettings = lazyWithRetry(() =>
  import('./pages/admin/Settings').then((m) => ({ default: m.AdminSettings }))
);
const AdminProfile = lazyWithRetry(() =>
  import('./pages/admin/Profile').then((m) => ({ default: m.AdminProfile }))
);

// Heavy shared Exam Builder (DOCX / AI parser)
const SmartAssignmentBuilderPage = lazyWithRetry(() =>
  import('./pages/shared/SmartAssignmentBuilderPage').then((m) => ({
    default: m.SmartAssignmentBuilderPage,
  }))
);

const CHUNK_RELOAD_KEY = 'azota_chunk_reload_ts';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
      const now = Date.now();
      if (now - lastReload > 15000) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

// Specialized Login Wrapper to redirect if already logged in
const LoginWrapper: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) return <Loading message="Đang kiểm tra phiên đăng nhập..." fullScreen />;
  if (user) {
    if (user.role === 'admin') return <Navigate to="/admin" replace />;
    if (user.role === 'teacher') return <Navigate to="/teacher" replace />;
    return <Navigate to="/student" replace />;
  }
  return <LoginPage />;
};

const RouteFallback: React.FC = () => (
  <div className="flex min-h-[50vh] w-full items-center justify-center">
    <span className="loader loader-sm" aria-label="Đang tải..." />
  </div>
);

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <ThemeSettingsProvider>
            <AppSettingsProvider>
              <DashboardConfigProvider>
                <CartProvider>
                  <PageTracker />
                  <Toaster richColors position="top-right" />
                  <Suspense fallback={<RouteFallback />}>
                    <Routes>
                      <Route path="/" element={<LandingPage />} />
                      <Route path="/courses" element={<PublicCourses />} />
                      <Route path="/login" element={<LoginWrapper />} />
                      <Route path="/register" element={<LoginWrapper />} />

                      {/* Admin Route Group */}
                      <Route
                        path="/admin"
                        element={
                          <RouteMiddleware allowedRoles={['admin']}>
                            <AdminLayout />
                          </RouteMiddleware>
                        }
                      >
                        <Route index element={<AdminOverview />} />
                        <Route path="users" element={<AdminUsers />} />
                        <Route path="assignments" element={<AdminAssignments />} />
                        <Route path="assignments/builder" element={<SmartAssignmentBuilderPage />} />
                        <Route path="courses" element={<AdminCourses />} />
                        <Route path="orders" element={<AdminOrders />} />
                        <Route path="vouchers" element={<AdminVouchers />} />
                        <Route path="communication" element={<AdminCommunication />} />
                        <Route path="audit-logs" element={<AdminAuditLogs />} />
                        <Route path="settings" element={<AdminSettings />} />
                        <Route path="profile" element={<AdminProfile />} />
                      </Route>

                      {/* Teacher Route Group */}
                      <Route
                        path="/teacher"
                        element={
                          <RouteMiddleware allowedRoles={['teacher']}>
                            <TeacherLayout />
                          </RouteMiddleware>
                        }
                      >
                        <Route index element={<TeacherOverview />} />
                        <Route path="assignments" element={<TeacherAssignments />} />
                        <Route path="assignments/builder" element={<SmartAssignmentBuilderPage />} />
                        <Route path="courses" element={<TeacherCourses />} />
                        <Route path="settings" element={<TeacherSettings />} />
                        <Route path="profile" element={<TeacherProfile />} />
                      </Route>

                      {/* Student Route Group */}
                      <Route
                        path="/student"
                        element={
                          <RouteMiddleware allowedRoles={['student']}>
                            <StudentLayout />
                          </RouteMiddleware>
                        }
                      >
                        <Route index element={<StudentHome />} />
                        <Route path="assignments" element={<StudentAssignments />} />
                        <Route path="courses" element={<StudentCourses />} />
                        <Route path="payment" element={<PaymentQR />} />
                        <Route path="payment/success" element={<PaymentSuccess />} />
                        <Route path="cart" element={<CartOrders />} />
                        <Route path="settings" element={<StudentSettings />} />
                        <Route path="profile" element={<StudentProfile />} />
                      </Route>

                      {/* Catch-all */}
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </CartProvider>
              </DashboardConfigProvider>
            </AppSettingsProvider>
          </ThemeSettingsProvider>
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
