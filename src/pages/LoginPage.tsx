import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { InstallPwaButton } from '../components/PwaInstallButton';
import { Alert, Brand, Button, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { errorText } from '../lib/api';
import { DEMO_ACCOUNTS, isDemoMode, resetDemoData } from '../lib/demo';

export function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const demoMode = isDemoMode();

  if (!loading && user) {
    return <Navigate to={user.harusGantiPin ? '/ganti-pin' : '/'} replace />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!username.trim()) {
      setError('Username wajib diisi.');
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setError('PIN harus terdiri dari 6 angka.');
      return;
    }
    setSubmitting(true);
    try {
      const loggedIn = await login(username.trim(), pin);
      navigate(loggedIn.harusGantiPin ? '/ganti-pin' : '/', { replace: true });
    } catch (caught) {
      setError(errorText(caught, 'Tidak dapat masuk. Silakan coba lagi.'));
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoAccount = (username: string, pin: string) => {
    setUsername(username);
    setPin(pin);
    setError('');
  };

  const resetDemo = () => {
    resetDemoData();
    window.location.reload();
  };

  return (
    <div className="login-page">
      <section className="login-art" aria-label="Tentang Absen Studio - Absensi Karyawan Klinik Ibu dan Anak">
        <div className="login-art-glow login-art-glow-one" />
        <div className="login-art-glow login-art-glow-two" />
        <div className="login-art-top">
          <Brand />
          <span className="login-art-badge"><Icon name="shield" size={15} /> Aman & terpercaya</span>
        </div>
        <div className="login-art-copy">
          <span className="login-art-kicker">Absensi klinik yang lebih hangat</span>
          <h1>Hadir lebih tertata, layanan lebih tenang.</h1>
          <p>
            Kelola kehadiran, jadwal, dan pengajuan klinik ibu dan anak dalam satu ruang yang mudah dipakai semua tim.
          </p>
        </div>
        <div className="login-art-card">
          <div className="login-art-card-icon"><Icon name="sparkles" size={23} /></div>
          <div>
            <strong>Semua sudah terhubung</strong>
            <span>Absensi, jadwal, kehadiran tim, dan laporan bulanan.</span>
          </div>
          <Icon name="checkCircle" size={22} className="login-art-check" />
        </div>
        <div className="login-art-points">
          <span><Icon name="qr" size={16} /> QR aman</span>
          <span><Icon name="mapPin" size={16} /> GPS klinik</span>
          <span><Icon name="camera" size={16} /> Selfie langsung</span>
        </div>
        <div className="login-heart" aria-hidden="true">♡</div>
      </section>

      <section className="login-form-side">
        <div className="login-mobile-brand mobile-only"><Brand /></div>
        <div className="login-card">
          <div className="login-mark mobile-only">
            <span className="login-mark-icon"><Icon name="sparkles" size={20} /></span>
            Selamat datang kembali
          </div>
          <div className="eyebrow">Portal karyawan</div>
          <h2>Masuk ke akun Anda</h2>
          <p className="login-sub">Gunakan username dan PIN 6 digit yang diberikan Admin klinik.</p>

          {demoMode ? (
            <section className="demo-access-panel" aria-label="Akun demo lokal">
              <div className="demo-access-heading">
                <strong>Akun Demo</strong>
                <span>Simulasi lokal</span>
              </div>
              <p>Data contoh hanya tersimpan di browser ini. Tidak terhubung ke atau mengubah database produksi.</p>
              <div className="demo-account-list">
                {DEMO_ACCOUNTS.map((account) => (
                  <div className="demo-account" key={account.username}>
                    <div className="demo-account-details">
                      <strong>{account.name} <span>· {account.role}</span></strong>
                      <small>Username: <b>{account.username}</b> · PIN: <b>{account.pin}</b></small>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Isi Otomatis Akun Demo — ${account.role}`}
                      onClick={() => fillDemoAccount(account.username, account.pin)}
                    >
                      Isi Otomatis Akun Demo
                    </Button>
                  </div>
                ))}
              </div>
              <button type="button" className="link-button demo-reset" onClick={resetDemo}>
                Reset data simulasi di browser ini
              </button>
            </section>
          ) : null}

          {error ? <Alert tone="error">{error}</Alert> : null}

          <form onSubmit={handleSubmit} className="form-stack" noValidate>
            <Field label="Username" htmlFor="login-username">
              <div className="input-with-icon">
                <Icon name="user" size={18} />
                <input
                  id="login-username"
                  className="input"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Contoh: siti"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={submitting}
                  autoFocus
                />
              </div>
            </Field>
            <Field label="PIN" htmlFor="login-pin" hint="PIN terdiri dari 6 angka.">
              <div className="input-with-icon input-with-action">
                <Icon name="lock" size={18} />
                <input
                  id="login-pin"
                  className="input pin-input"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  autoComplete="current-password"
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="input-action"
                  onClick={() => setShowPin((current) => !current)}
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                >
                  <Icon name={showPin ? 'eyeOff' : 'eye'} size={19} />
                </button>
              </div>
            </Field>
            <Button type="submit" size="lg" block loading={submitting} iconRight="arrowRight">
              {submitting ? 'Memeriksa…' : 'Masuk ke aplikasi'}
            </Button>
          </form>

          <div className="login-help">
            <span><Icon name="info" size={16} /> Lupa PIN? Hubungi Admin klinik untuk reset PIN sementara.</span>
            <span><Icon name="lock" size={16} /> Jangan bagikan PIN Anda kepada siapa pun.</span>
          </div>
          <div className="login-install">
            <InstallPwaButton variant="outline" block label="Install Absen Studio" />
          </div>
          <div className="login-footer">Absen Studio - Absensi Karyawan Klinik Ibu dan Anak</div>
        </div>
      </section>
    </div>
  );
}
