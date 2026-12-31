import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { formatDateLong, roleLabel, todayInTimezone } from '../lib/format';
import type { AttendanceHome, AttendanceMethod } from '../types';
import { Avatar, Brand, Button, Spinner, cx } from './ui';
import { Icon, type IconName } from './Icon';
import { InstallPwaButton } from './PwaInstallButton';
import { isDemoMode } from '../lib/demo';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  group: 'utama' | 'kepala' | 'admin';
  approval?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Beranda', icon: 'home', group: 'utama' },
  { to: '/kehadiran', label: 'Kehadiran tim', icon: 'users', group: 'utama' },
  { to: '/jadwal', label: 'Jadwal', icon: 'calendar', group: 'utama' },
  { to: '/riwayat', label: 'Riwayat', icon: 'history', group: 'utama' },
  { to: '/pengajuan', label: 'Pengajuan', icon: 'clipboard', group: 'utama' },
  { to: '/profil', label: 'Profil & keamanan', icon: 'user', group: 'utama' },
  { to: '/dasbor', label: 'Dasbor hari ini', icon: 'dashboard', group: 'kepala' },
  { to: '/laporan', label: 'Laporan bulanan', icon: 'chart', group: 'kepala' },
  { to: '/pengajuan?tab=perlu', label: 'Persetujuan', icon: 'checkCircle', group: 'kepala', approval: true },
  { to: '/admin/karyawan', label: 'Karyawan & cuti', icon: 'users', group: 'admin' },
  { to: '/admin/absensi', label: 'Absensi karyawan', icon: 'clock', group: 'admin' },
  { to: '/admin/shift', label: 'Shift kerja', icon: 'clock', group: 'admin' },
  { to: '/admin/jadwal', label: 'Atur jadwal', icon: 'calendar', group: 'admin' },
  { to: '/admin/lokasi', label: 'Lokasi & QR', icon: 'mapPin', group: 'admin' },
  { to: '/admin/pengaturan', label: 'Pengaturan', icon: 'settings', group: 'admin' },
];

const BOTTOM_LEFT_ITEMS: NavItem[] = [
  { to: '/', label: 'Beranda', icon: 'home', group: 'utama' },
  { to: '/jadwal', label: 'Jadwal', icon: 'calendar', group: 'utama' },
];

const BOTTOM_RIGHT_ITEMS: NavItem[] = [
  { to: '/pengajuan', label: 'Pengajuan', icon: 'clipboard', group: 'utama' },
  { to: '/riwayat', label: 'Riwayat', icon: 'history', group: 'utama' },
];

function isItemActive(item: NavItem, pathname: string, search: string): boolean {
  const [path] = item.to.split('?');
  if (item.approval) return pathname === path && search.includes('tab=perlu');
  if (path === '/') return pathname === '/';
  if (path === '/pengajuan') {
    return pathname.startsWith('/pengajuan') && !search.includes('tab=perlu');
  }
  return pathname === path || pathname.startsWith(`${path}/`);
}

function NavList({
  items,
  onNavigate,
}: {
  items: NavItem[];
  onNavigate?: () => void;
}) {
  const location = useLocation();
  return (
    <div className="nav-list">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          className={cx('nav-item', isItemActive(item, location.pathname, location.search) && 'is-active')}
        >
          <span className="nav-icon"><Icon name={item.icon} size={19} /></span>
          <span>{item.label}</span>
        </Link>
      ))}
    </div>
  );
}

export function AppShell() {
  const { user, settings, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [attendance, setAttendance] = useState<{
    aksiUtama: 'masuk' | 'pulang' | null;
    metode: AttendanceMethod;
  }>({
    aksiUtama: null,
    metode: settings?.metodeAbsensi === 'selfie' ? 'selfie' : 'qr',
  });

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!user || user.peran.includes('admin') || user.peran.includes('kepala')) return;
    let active = true;
    api<AttendanceHome>('attendance.home')
      .then((data) => {
        if (!active) return;
        setAttendance({
          aksiUtama: data.aksiUtama,
          metode: data.pengaturan.metodeAbsensi === 'selfie' ? 'selfie' : 'qr',
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.id, location.pathname, settings?.metodeAbsensi]);

  if (!user || !settings) return null;
  const isHead = user.peran.includes('kepala') || user.peran.includes('admin');
  const isAdmin = user.peran.includes('admin');
  const isExempt = user.peran.includes('admin') || user.peran.includes('kepala');
  const primary = NAV_ITEMS.filter((item) => item.group === 'utama');
  const headItems = NAV_ITEMS.filter((item) => item.group === 'kepala');
  const adminItems = NAV_ITEMS.filter((item) => item.group === 'admin');
  const dateLabel = formatDateLong(todayInTimezone(settings.zonaWaktu, now));
  const profilePhotoUrl = user.fotoProfilId
    ? `/api/file/${encodeURIComponent(user.fotoProfilId)}`
    : undefined;
  const attendHref = isExempt
    ? '/kehadiran'
    : attendance.aksiUtama
      ? `/absen?jenis=${attendance.aksiUtama}`
      : '/';
  const attendIcon: IconName = isExempt
    ? 'users'
    : attendance.aksiUtama === 'pulang'
      ? 'logout'
      : attendance.metode === 'selfie'
        ? 'camera'
        : 'qr';
  const attendLabel = isExempt
    ? 'Lihat kehadiran tim'
    : attendance.aksiUtama === 'pulang'
      ? 'Absen pulang'
      : 'Absen masuk';
  const attendShortLabel = isExempt ? 'Tim' : 'Absen';

  const handleLogout = async () => {
    await logout();
    navigate('/masuk', { replace: true });
  };

  const renderGroups = (mobile = false) => (
    <>
      <div className="nav-group">
        <div className="nav-group-label">Ruang kerja</div>
        <NavList items={primary} onNavigate={mobile ? () => setDrawerOpen(false) : undefined} />
      </div>
      {isHead ? (
        <div className="nav-group">
          <div className="nav-group-label">Dasbor & persetujuan</div>
          <NavList items={headItems} onNavigate={mobile ? () => setDrawerOpen(false) : undefined} />
        </div>
      ) : null}
      {isAdmin ? (
        <div className="nav-group">
          <div className="nav-group-label">Admin</div>
          <NavList items={adminItems} onNavigate={mobile ? () => setDrawerOpen(false) : undefined} />
        </div>
      ) : null}
    </>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar desktop-only" aria-label="Navigasi utama">
        <Link to="/" className="brand-link" aria-label="Ke beranda absensi-klinik — Absen Studio - Absensi Karyawan Klinik Ibu dan Anak">
          <Brand />
        </Link>
        <nav className="sidebar-nav">{renderGroups()}</nav>
        <div className="sidebar-footer">
          <Link to="/profil" className="user-card user-card-link" aria-label="Buka profil dan pengaturan akun">
            <Avatar name={user.nama} photoUrl={profilePhotoUrl} />
            <div className="user-card-copy">
              <strong>{user.nama}</strong>
              <span>{roleLabel(user.peran)}</span>
            </div>
          </Link>
          <div className="sidebar-actions">
            <InstallPwaButton block />
            <Link to="/profil" className="btn btn-ghost btn-sm btn-block">
              <Icon name="user" size={16} />
              <span>Profil & keamanan</span>
            </Link>
            <Button variant="ghost" size="sm" icon="logout" block onClick={handleLogout}>
              Keluar
            </Button>
          </div>
        </div>
      </aside>

      <div className="shell-main">
        {isDemoMode() ? (
          <div className="demo-mode-banner" role="status">
            Mode simulasi — perubahan disimpan lokal di browser ini, bukan ke database produksi.
          </div>
        ) : null}
        <header className="topbar">
          <button
            type="button"
            className="icon-btn menu-button mobile-only"
            onClick={() => setDrawerOpen(true)}
            aria-label="Buka menu navigasi"
          >
            <Icon name="menu" size={22} />
          </button>
          <Link to="/" className="mobile-brand mobile-only" aria-label="Beranda">
            <Brand compact />
          </Link>
          <div className="topbar-spacer" />
          <div className="topbar-date desktop-only">
            <Icon name="calendar" size={16} />
            <span>{dateLabel}</span>
          </div>
          <div className="secure-pill desktop-only">
            <Icon name="shield" size={15} />
            <span>Data terlindungi</span>
          </div>
        </header>
        <main className="page-content">
          <Suspense fallback={<div className="card"><Spinner label="Memuat halaman…" /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <nav className="bottom-nav mobile-only has-attend" aria-label="Navigasi bawah">
        {BOTTOM_LEFT_ITEMS.map((item) => {
          const active = isItemActive(item, location.pathname, location.search);
          return (
            <Link key={item.to} to={item.to} className={cx('bottom-nav-item', active && 'is-active')}>
              <span className="bottom-icon"><Icon name={item.icon} size={21} /></span>
              <span>{item.label}</span>
            </Link>
          );
        })}
        <div className="bottom-attend-slot">
          <Link
            to={attendHref}
            className={cx(
              'bottom-attend-button',
              isExempt && 'is-exempt',
              attendance.aksiUtama === 'pulang' && 'is-pulang',
              location.pathname === (isExempt ? '/kehadiran' : '/absen') && 'is-active',
            )}
            aria-label={attendance.aksiUtama ? attendLabel : 'Buka beranda untuk melihat status absensi'}
          >
            <span className="bottom-attend-icon"><Icon name={attendIcon} size={31} /></span>
            <span className="bottom-attend-label">{attendShortLabel}</span>
          </Link>
        </div>
        {BOTTOM_RIGHT_ITEMS.map((item) => {
          const active = isItemActive(item, location.pathname, location.search);
          return (
            <Link key={item.to} to={item.to} className={cx('bottom-nav-item', active && 'is-active')}>
              <span className="bottom-icon"><Icon name={item.icon} size={21} /></span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {drawerOpen ? (
        <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrawerOpen(false); }}>
          <aside className="drawer" role="dialog" aria-modal="true" aria-label="Menu navigasi">
            <div className="drawer-head">
              <Brand />
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Tutup menu">
                <Icon name="close" size={21} />
              </button>
            </div>
            <button
              type="button"
              className="drawer-user drawer-user-button"
              onClick={() => { setDrawerOpen(false); navigate('/profil'); }}
            >
              <Avatar name={user.nama} size="lg" photoUrl={profilePhotoUrl} />
              <div>
                <strong>{user.nama}</strong>
                <span>{roleLabel(user.peran)}</span>
                <small>{user.username}</small>
              </div>
              <Icon name="chevronRight" size={18} />
            </button>
            <nav className="drawer-nav">{renderGroups(true)}</nav>
            <div className="drawer-footer">
              <InstallPwaButton variant="outline" block />
              <Button variant="outline" icon="user" block onClick={() => { setDrawerOpen(false); navigate('/profil'); }}>
                Profil & keamanan
              </Button>
              <Button variant="ghost" icon="logout" block onClick={handleLogout}>
                Keluar
              </Button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
