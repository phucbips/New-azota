# Chart

Stack: React 18.3, Vite 6, TypeScript 5.6, Tailwind CSS 3.4, Radix UI (shadcn/ui), Framer Motion 12, React Router 6, Recharts, TanStack Table, i18next (vi/en), Firebase, PayOS
Platforms: web (desktop + mobile responsive)
Visits: on

## Top tasks
1. Discover courses & sign in — `src/pages/public/Landing.tsx`, `src/pages/public/PublicCourses.tsx`
2. View courses, complete & submit assignments, pay for orders — `src/pages/student/Home.tsx`, `src/pages/student/Assignments.tsx`, `src/pages/student/CartOrders.tsx`, `src/pages/student/PaymentQR.tsx`
3. Create and grade smart assignments & manage classes — `src/pages/teacher/Overview.tsx`, `src/pages/teacher/Assignments.tsx`, `src/pages/shared/SmartAssignmentBuilderPage.tsx`
4. Manage users, courses, orders, vouchers, finance, and settings — `src/pages/admin/Overview.tsx`, `src/pages/admin/Settings.tsx`, `src/pages/admin/Courses.tsx`

## Users and context
Vietnamese students, teachers, and LMS admins using EduPlatform / Azota LMS on desktop browsers (teachers/admins creating exams and managing classes) and mobile browsers (students reviewing courses and taking assignments).

## Brand
- Color: Indigo primary `hsl(243 75% 59%)` (dark: `hsl(239 84% 70%)`) on Neutral Zinc surfaces (`DESIGN.md`), with 5 selectable accent themes (`indigo`, `blue`, `purple`, `green`, `orange`) and semantic status tokens (`success`, `warning`, `info`, `destructive`).
- Type: `'Be Vietnam Pro', ui-sans-serif, system-ui, sans-serif` across headings, body, and controls (weights 400/500/600/700, `tracking-tight` on headings).
- Keep: Modern minimal aesthetic inspired by Linear, Vercel, and Notion (`DESIGN.md`); 3-tier border radius (`rounded-lg` controls, `rounded-xl` containers, `rounded-full` badges/avatars); zero decorative gradients or bouncy scale animations; unified `<Button>` / `<SaaSButton>` primitives; Vietnamese + English i18n (`src/locales/vi.json`, `en.json`).
- Style: none

## Accepted
- Default homepage stats (`appSettings.service.ts`) and sample testimonials (`TestimonialCarousel.tsx`) preserved per user decision so Admin can manage homepage sections dynamically from Settings.

## Off limits
- Business logic, Firebase/PayOS payment flows, Firestore/Storage security rules, and `graphify-out/` (update via `graphify update .` after structural changes per `CLAUDE.md`).
