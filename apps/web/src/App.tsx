import { Suspense } from "react";
import { Outlet, Route, Routes, useLocation } from "react-router-dom";
import { ChunkErrorBoundary } from "./components/ChunkErrorBoundary";
import { Layout } from "./components/Layout";
import { Loading } from "./components/Loading";
import { RequireAuth } from "./components/RequireAuth";
import { HomeRoute } from "./pages/HomeRoute";
import { AccountPage } from "./pages/AccountPage";
import { ConnectPage } from "./pages/ConnectPage";
import { InvitePage } from "./pages/InvitePage";
import { LoginPage } from "./pages/LoginPage";
import { NewProjectPage } from "./pages/NewProjectPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProjectPage } from "./pages/ProjectPage";
import { RegisterPage } from "./pages/RegisterPage";
import {
  BugNewPage,
  BugPage,
  BugsPage,
  CaseFormPage,
  CasePage,
  CasesPage,
  ComparePage,
  CrowdTriagePage,
  CycleFormPage,
  CyclePage,
  CyclesPage,
  FlakyPage,
  ManualExecutePage,
  ManualRunNewPage,
  ManualRunPage,
  ManualRunsPage,
  RunPage,
  RunsPage,
  TestHistoryPage,
  VersionsPage,
} from "./pages/project/lazyPages";
import {
  CrowdCyclePage,
  CrowdDirectoryPage,
  CrowdLeaderboardPage,
  CrowdMePage,
  CrowdMyReportPage,
  CrowdReportFormPage,
  CrowdTesterPage,
} from "./pages/crowd/lazyCrowdPages";
import { ProjectSettingsPage } from "./pages/settings/ProjectSettingsPage";

/** Kerangka netral selama chunk halaman diunduh; kegagalan mengunduh ditangkap agar aplikasi tidak menjadi layar kosong. */
function LazyBoundary() {
  const { pathname, search } = useLocation();
  return (
    <ChunkErrorBoundary resetKey={`${pathname}${search}`}>
      <Suspense fallback={<Loading label="Memuat halaman…" />}>
        <Outlet />
      </Suspense>
    </ChunkErrorBoundary>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        {/* Beranda di luar RequireAuth: anonim melihat landing page, user masuk melihat daftar project (HomeRoute). */}
        <Route path="/" element={<HomeRoute />} />
        <Route element={<RequireAuth />}>
          <Route path="/projects/new" element={<NewProjectPage />} />
          <Route path="/connect" element={<ConnectPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/p/:slug/settings" element={<ProjectSettingsPage />} />
        </Route>
        {/* Pratinjau undangan terbuka tanpa login; menerima baru meminta login (lihat InvitePage). */}
        <Route path="/invite/:token" element={<InvitePage />} />
        {/* Tanpa RequireAuth: project publik terbuka untuk anonim. */}
        <Route path="/p/:slug" element={<ProjectPage />} />
        <Route element={<LazyBoundary />}>
          {/* Area publik crowdtesting (spec Tahap 5 §9.2); `/crowd/me` butuh login. */}
          <Route path="/crowd" element={<CrowdDirectoryPage />} />
          <Route path="/crowd/c/:id" element={<CrowdCyclePage />} />
          <Route path="/crowd/leaderboard" element={<CrowdLeaderboardPage />} />
          <Route path="/crowd/testers/:userId" element={<CrowdTesterPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/crowd/me" element={<CrowdMePage />} />
            <Route path="/crowd/c/:id/report" element={<CrowdReportFormPage />} />
            <Route path="/crowd/r/:reportId" element={<CrowdMyReportPage />} />
            <Route path="/crowd/r/:reportId/edit" element={<CrowdReportFormPage />} />
          </Route>
          <Route path="/p/:slug/runs" element={<RunsPage />} />
          <Route path="/p/:slug/runs/:runId" element={<RunPage />} />
          <Route path="/p/:slug/flaky" element={<FlakyPage />} />
          <Route path="/p/:slug/compare" element={<ComparePage />} />
          <Route path="/p/:slug/versions" element={<VersionsPage />} />
          <Route path="/p/:slug/tests/:testCaseId" element={<TestHistoryPage />} />
          <Route path="/p/:slug/cases" element={<CasesPage />} />
          <Route path="/p/:slug/cases/new" element={<CaseFormPage />} />
          <Route path="/p/:slug/cases/:number" element={<CasePage />} />
          <Route path="/p/:slug/cases/:number/edit" element={<CaseFormPage />} />
          <Route path="/p/:slug/manual-runs" element={<ManualRunsPage />} />
          <Route path="/p/:slug/manual-runs/new" element={<ManualRunNewPage />} />
          <Route path="/p/:slug/manual-runs/:number" element={<ManualRunPage />} />
          <Route path="/p/:slug/manual-runs/:number/cases/:id" element={<ManualExecutePage />} />
          <Route path="/p/:slug/cycles" element={<CyclesPage />} />
          <Route path="/p/:slug/cycles/new" element={<CycleFormPage />} />
          <Route path="/p/:slug/cycles/:number" element={<CyclePage />} />
          <Route path="/p/:slug/cycles/:number/edit" element={<CycleFormPage />} />
          <Route path="/p/:slug/crowd-reports/:number" element={<CrowdTriagePage />} />
          <Route path="/p/:slug/bugs" element={<BugsPage />} />
          <Route path="/p/:slug/bugs/new" element={<BugNewPage />} />
          <Route path="/p/:slug/bugs/:number" element={<BugPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
