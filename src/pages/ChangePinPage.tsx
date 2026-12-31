import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Alert, Brand, Button, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';

export function ChangePinPage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [pinLama, setPinLama] = useState('');
  const [pinBaru, setPinBaru] = useState('');
  const [konfirmasi, setKonfirmasi] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user) return null;
  const forced = user.harusGantiPin;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(pinLama)) {
      setError('PIN saat ini harus terdiri dari 6 angka.');
      return;
    }
    if (!/^\d{6}$/.test(pinBaru)) {
      setError('PIN baru harus terdiri dari 6 angka.');
      return;
    }
    if (pinBaru === pinLama) {
      setError('PIN baru harus berbeda dari PIN saat ini.');
      return;
    }
    if (pinBaru !== konfirmasi) {
      setError('Ulangi PIN baru dengan tepat.');
      return;
    }
    setSaving(true);
    try {
      const result = await api<{ pesan: string }>('auth.changePin', { pinLama, pinBaru });
      await refresh();
      showToast(result.pesan || 'PIN berhasil diubah.');
      navigate('/', { replace: true });
    } catch (caught) {
      setError(errorText(caught, 'PIN gagal diubah. Silakan coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/masuk', { replace: true });
  };

  return (
    <div className="pin-page">
      <div className="pin-card card">
        <div className="pin-top">
          <Brand />
          {!forced ? (
            <Link to="/" className="btn btn-ghost btn-sm"><Icon name="chevronLeft" size={16} /> Kembali</Link>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
              <Icon name="logout" size={16} /> Keluar
            </button>
          )}
        </div>
        <div className="pin-icon"><Icon name="key" size={28} /></div>
        <div className="eyebrow">{forced ? 'Langkah keamanan pertama' : 'Keamanan akun'}</div>
        <h1>{forced ? 'Buat PIN baru Anda' : 'Ubah PIN'}</h1>
        <p className="pin-sub">
          {forced
            ? 'Anda masuk dengan PIN sementara. Ganti dengan PIN 6 digit yang hanya Anda ketahui sebelum melanjutkan.'
            : 'Gunakan PIN saat ini untuk membuat PIN baru. Sesi di perangkat lain akan dikeluarkan.'}
        </p>
        {forced ? (
          <Alert tone="info">
            PIN sementara berlaku untuk satu kali masuk. Jangan gunakan PIN yang mudah ditebak seperti tanggal lahir.
          </Alert>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <Field label="PIN saat ini" htmlFor="pin-old">
            <input
              id="pin-old"
              className="input pin-input"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinLama}
              onChange={(event) => setPinLama(event.target.value.replace(/\D/g, '').slice(0, 6))}
              autoComplete="current-password"
              placeholder="••••••"
              disabled={saving}
              autoFocus
            />
          </Field>
          <div className="form-grid">
            <Field label="PIN baru" htmlFor="pin-new">
              <input
                id="pin-new"
                className="input pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pinBaru}
                onChange={(event) => setPinBaru(event.target.value.replace(/\D/g, '').slice(0, 6))}
                autoComplete="new-password"
                placeholder="6 angka"
                disabled={saving}
              />
            </Field>
            <Field label="Ulangi PIN baru" htmlFor="pin-confirm">
              <input
                id="pin-confirm"
                className="input pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={konfirmasi}
                onChange={(event) => setKonfirmasi(event.target.value.replace(/\D/g, '').slice(0, 6))}
                autoComplete="new-password"
                placeholder="6 angka"
                disabled={saving}
              />
            </Field>
          </div>
          <Button type="submit" size="lg" block loading={saving} icon="save">
            {saving ? 'Menyimpan…' : forced ? 'Simpan PIN & lanjutkan' : 'Simpan PIN baru'}
          </Button>
        </form>
        <p className="pin-foot"><Icon name="shield" size={15} /> PIN disimpan sebagai hash bersalt dan tidak pernah ditampilkan kembali.</p>
      </div>
    </div>
  );
}
