import { Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Brand, Spinner } from './components/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './components/Toast';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';

const ChangePinPage = lazy(() => import('./pages/ChangePinPage').then((module) => ({ default: module.ChangePinPage })));
const SchedulePage = lazy(() => import('./pages/SchedulePage').then((module) => ({ default: module.SchedulePage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((module) => ({ default: module.HistoryPage })));
const RequestsPage = lazy(() => import('./pages/RequestsPage').then((module) => ({ default: module.RequestsPage })));
const RequestNewPage = lazy(() => import('./pages/RequestNewPage').then((module) => ({ default: module.RequestNewPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const AttendanceFlowPage = lazy(() => import('./pages/AttendanceFlowPage').then((module) => ({ default: module.AttendanceFlowPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((module) => ({ default: module.ReportsPage })));
const EmployeesPage = lazy(() => import('./pages/admin/EmployeesPage').then((module) => ({ default: module.EmployeesPage })));
const ShiftsPage = lazy(() => import('./pages/admin/ShiftsPage').then((module) => ({ default: module.ShiftsPage })));
const AdminSchedulesPage = lazy(() => import('./pages/admin/AdminSchedulesPage').then((module) => ({ default: module.AdminSchedulesPage })));
const LocationsPage = lazy(() => import('./pages/admin/LocationsPage').then((module) => ({ default: module.LocationsPage })));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage').then((module) => ({ default: module.SettingsPage })));
const AdminAttendancePage = lazy(() => import('./pages/admin/AdminAttendancePage').then((module) => ({ default: module.AdminAttendancePage })));
const TeamAttendancePage = lazy(() => import('./pages/TeamAttendancePage').then((module) => ({ default: module.TeamAttendancePage })));
const QrScreenPage = lazy(() => import('./pages/QrScreenPage').then((module) => ({ default: module.QrScreenPage })));

function FullPageLoading({ label = 'Memeriksa sesi Anda…' }: { label?: string }) {
  return (
    <div className="full-page-loading">
      <Brand />
      <Spinner label={label} />
    </div>
  );
}

function ProtectedShell() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/masuk" replace state={{ from: location.pathname + location.search }} />;
  if (user.harusGantiPin) return <Navigate to="/ganti-pin" replace />;
  return <AppShell />;
}

function ProtectedPinPage() {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/masuk" replace />;
  return <ChangePinPage />;
}

function ProtectedQrScreen() {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/masuk" replace />;
  if (user.harusGantiPin) return <Navigate to="/ganti-pin" replace />;
  if (!user.peran.includes('admin')) return <Navigate to="/" replace />;
  return (
    <Suspense fallback={<FullPageLoading label="Menyiapkan QR layar…" />}>
      <QrScreenPage />
    </Suspense>
  );
}

function RequireRole({ role, children }: { role: 'kepala' | 'admin'; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/masuk" replace />;
  const allowed =
    role === 'kepala'
      ? user.peran.includes('kepala') || user.peran.includes('admin')
      : user.peran.includes('admin');
  if (!allowed) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRouter({ children }: { children: ReactNode }) {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return <HashRouter>{children}</HashRouter>;
  return <BrowserRouter basename={import.meta.env.BASE_URL}>{children}</BrowserRouter>;
}

export function App() {
  return (
    <AppRouter>
      <ToastProvider>
        <AuthProvider>
          <Suspense fallback={<FullPageLoading label="Menyiapkan halaman…" />}>
            <Routes>
              <Route path="/masuk" element={<LoginPage />} />
              <Route path="/ganti-pin" element={<ProtectedPinPage />} />
              <Route path="/qr-layar/:lokasiId" element={<ProtectedQrScreen />} />
              <Route element={<ProtectedShell />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/absen" element={<AttendanceFlowPage />} />
                <Route path="/jadwal" element={<SchedulePage />} />
                <Route path="/riwayat" element={<HistoryPage />} />
                <Route path="/profil" element={<ProfilePage />} />
                <Route path="/kehadiran" element={<TeamAttendancePage />} />
                <Route path="/pengajuan" element={<RequestsPage />} />
                <Route path="/pengajuan/baru" element={<RequestNewPage />} />
                <Route path="/dasbor" element={<RequireRole role="kepala"><DashboardPage /></RequireRole>} />
                <Route path="/laporan" element={<RequireRole role="kepala"><ReportsPage /></RequireRole>} />
                <Route path="/admin" element={<Navigate to="/admin/karyawan" replace />} />
                <Route path="/admin/karyawan" element={<RequireRole role="admin"><EmployeesPage /></RequireRole>} />
                <Route path="/admin/absensi" element={<RequireRole role="admin"><AdminAttendancePage /></RequireRole>} />
                <Route path="/admin/shift" element={<RequireRole role="admin"><ShiftsPage /></RequireRole>} />
                <Route path="/admin/jadwal" element={<RequireRole role="admin"><AdminSchedulesPage /></RequireRole>} />
                <Route path="/admin/lokasi" element={<RequireRole role="admin"><LocationsPage /></RequireRole>} />
                <Route path="/admin/pengaturan" element={<RequireRole role="admin"><SettingsPage /></RequireRole>} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </ToastProvider>
    </AppRouter>
  );
}
