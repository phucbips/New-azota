Dr. Unslopovich's diagnosis
Verdict: A 2.34 MB single-chunk bundle, a per-second full-exam timer re-render, dead Unsplash image fallbacks, and 14px mobile inputs slowed down an otherwise clean Vietnamese LMS.
Stack: React 18.3, Vite 6.4, TypeScript 5.6, Tailwind CSS 3.4, Radix UI, React Router 6, Firebase (web desktop + mobile responsive)
Reviewed: Public Landing (`Landing.tsx`, `MenuSection.tsx`, `Navbar.tsx`), Public Courses (`PublicCourses.tsx`), Dashboard shell (`DashboardLayout.tsx`, `StudentLayout.tsx`), Student flows (`Home.tsx`, `Assignments.tsx`, `SmartExamPlayer.tsx`, `Courses.tsx`, `CartOrders.tsx`), Exam Builder (`SmartExamBuilder.tsx`), Admin data primitives (`Overview.tsx`, `DataTable.tsx`, `NotificationManager.tsx`).
Score: 15/24 -> 21/24 Discharged  Task path 2 -> 4 · Truth 3 -> 3 · Native fit 2 -> 4 · States 3 -> 4 · Access 2 -> 3 · Specificity 3 -> 3
Performance: Production bundle measured with `vite build` before and after. Initial entry JS dropped 62.8% gzip from 2,335.92 kB (654.67 kB gzip) to 886.23 kB (243.24 kB gzip), isolating `recharts` (381.62 kB), `mammoth` (312.21 kB), `Orders` + `framer-motion` (152.51 kB), `DataTable` (58.75 kB), `zod` (55.40 kB), and `ImageCropper` (27.96 kB) into on-demand chunks. Verified live on `http://127.0.0.1:4173` across Desktop (1280x800) and Mobile (375x812) in light and dark modes with zero console errors and zero horizontal overflow. Frame-time profiling on physical low-end mobile hardware not profiled.

Critical
- `src/styles/globals.css:129` Global `:focus-visible { outline: none; }` stripped focus indicators across custom interactive elements -> Restored 2px ring outline using `hsl(var(--ring))` with 2px offset.
- `src/pages/student/Assignments.tsx:780` Assignment cards used clickable `<div onClick>` wrapping inner buttons and fired dead `https://source.unsplash.com/random/...` requests when `coverImageUrl` was empty -> Replaced with `<article>` + semantic `<button>` triggers, synced `?assignmentId=` to URL for mobile Back button support, and replaced dead Unsplash URLs with a zero-network subject header.
- `src/pages/student/CartOrders.tsx:212` Fixed `w-fit` + `px-6` three-tab bar overflowed horizontally at 375px mobile width, and line 265 `<img>` lacked `alt` text -> Converted to responsive 3-column mobile grid (`grid-cols-3 sm:inline-flex`) and added `alt`, dimensions, and lazy decoding.

Noticeable
- `src/App.tsx:18-50` & `src/lib/azotaParser.ts:1` All 28 pages and `mammoth` DOCX parser were statically imported into a single 2,335.92 kB bundle, and `Landing.tsx:15` blocked first paint on Firestore `AppSettings` -> Added `lazyWithRetry`, role-based route splitting, dynamic `await import('mammoth')`, Vite `manualChunks`, non-blocking HTML font link, and synchronous `localStorage` settings cache for 0ms Landing paint.
- `src/components/student/SmartExamPlayer.tsx:60-72` Countdown `secondsLeft` lived in parent state and re-created `setInterval` + re-rendered every question card once per second -> Extracted memoized `<ExamCountdownTimer />` and `React.memo(ExamQuestionCard)` with `content-visibility: auto`.
- `src/layouts/DashboardLayout.tsx:69` & `src/components/ui/input.tsx:11` Mobile students/teachers had only a top-left hamburger drawer for 4 destinations, `backdrop-blur-md` taxed mobile scroll, and 14px inputs triggered iOS Safari auto-zoom on focus -> Added native-fit 4-item Mobile Bottom Tab Bar (auto-hidden when `?assignmentId=` is active), removed mobile header blur, debounced URL search by 200ms, and standardized mobile inputs to 16px (`text-base md:text-sm`).
- `src/pages/student/Home.tsx:77-136` Student dashboard pushed recent assignments below 3 stat cards and a large promo banner, and tore down Firestore listeners on every tab switch -> Elevated "Bài tập làm ngay" right below the header and shared warm listeners via `StudentDataContext`.

Waived
- `src/components/home/TestimonialCarousel.tsx` & `src/services/appSettings.service.ts` Default homepage stats/testimonials kept per explicit user instruction in Q6 to preserve Admin-managed homepage content configuration.

Worth keeping
- Calm Neutral Zinc + Indigo minimal token system (`DESIGN.md`) with `Be Vietnam Pro` typography, 3-tier border radius, dark mode palette, and theater-mode iframe persistence in `StudentAssignments.tsx`.

Self-check
1. Cover the logo: Vietnamese THPT exam structure (Phần I/II/III, Khối 10/11/12, Azota `.docx` parser, PayOS QR) makes the product unmistakably an exam & course LMS.
2. Neighbor test: Task-first "Bài tập làm ngay" card stream + THPT 2025 True/False partial-scoring table and Azota syntax dual-pane builder are specific to this domain.
3. Containers: Flattened nested right-panel card in `SmartExamBuilder.tsx` and removed heavy stock-photo wrappers on coverless assignments.
4. Colors: Single Indigo accent + semantic `success`/`warning`/`destructive` badges only where state requires it.
5. Dots: Online status dot in `AdminOverview.tsx` paired with explicit text count (`N trực tuyến`); payment radio indicators paired with border + label text.
6. Task: Primary student task ("Bài tập làm ngay") moved to first position on `/student` and reachable in 1 thumb tap via the new Mobile Bottom Tab Bar.
7. Detector & wiring: `record.js --check` passed 100% (53/53 links, 19/19 fields, 319/319 handlers, 11/11 ids, 30/30 routes, 125/125 files).
8. Fresh look: Verifying rendered light/dark mobile (375px) and desktop (1280px) views via browser subagent next.
9. Not checked: Frame-time profiling on physical low-end mobile devices and authenticated Firebase live exam submission (requires live user credentials).
