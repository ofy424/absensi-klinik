import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Alert, Badge, Button, Field, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import { roleLabel } from '../lib/format';
import { compressProfileImage, type ProfilePhoto } from '../lib/image';
import type { User } from '../types';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function ProfilePage() {
  const { user, refresh } = useAuth();
  const { showToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [nama, setNama] = useState(user?.nama || '');
  const [email, setEmail] = useState(user?.email || '');
  const [photo, setPhoto] = useState<ProfilePhoto | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNama(user?.nama || '');
    setEmail(user?.email || '');
  }, [user?.id]);

  if (!user) return null;

  const existingPhoto = !removePhoto && user.fotoProfilId
    ? `/api/file/${encodeURIComponent(user.fotoProfilId)}`
    : '';
  const photoPreview = photo?.dataUrl || existingPhoto;

  const handlePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setPhotoError('');
    if (!file) return;
    try {
      const compressed = await compressProfileImage(file);
      setPhoto(compressed);
      setRemovePhoto(false);
    } catch (caught) {
      setPhotoError(errorText(caught, 'Foto profil tidak dapat diproses. Pilih foto lain.'));
    } finally {
      event.target.value = '';
    }
  };

  const removeSelectedPhoto = () => {
    setPhoto(null);
    setRemovePhoto(true);
    setPhotoError('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setFieldErrors({});
    const errors: Record<string, string> = {};
    if (nama.trim().length < 2) errors.nama = 'Nama lengkap minimal 2 karakter.';
    if (nama.trim().length > 80) errors.nama = 'Nama lengkap maksimal 80 karakter.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Masukkan alamat email yang valid.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { nama: nama.trim(), email: email.trim() };
      if (photo) payload.fotoBase64 = photo.base64;
      else if (removePhoto) payload.hapusFoto = true;
      const response = await api<{ pengguna: User; pesan: string }>('profile.update', payload);
      await refresh();
      setPhoto(null);
      setRemovePhoto(false);
      showToast(response.pesan || 'Profil berhasil diperbarui.');
    } catch (caught) {
      setError(errorText(caught, 'Profil belum dapat disimpan. Silakan coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Pengaturan akun"
        title="Profil & keamanan"
        subtitle="Perbarui foto profil, nama, dan email Anda. Semua pengguna dapat mengubah data akunnya sendiri."
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="profile-layout">
        <section className="card profile-photo-card">
          <div className="profile-photo-wrap">
            {photoPreview ? (
              <img src={photoPreview} alt={`Foto profil ${nama || user.nama}`} />
            ) : (
              <span className="profile-photo-initials">{initials(nama || user.nama) || '?'}</span>
            )}
          </div>
          <div>
            <h2>{nama || user.nama}</h2>
            <p>@{user.username} · {roleLabel(user.peran)}</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/*"
            className="visually-hidden"
            onChange={(event) => void handlePhoto(event)}
            aria-label="Pilih foto profil"
          />
          <div className="profile-photo-actions">
            <Button variant="outline" icon="upload" size="sm" onClick={() => fileRef.current?.click()} disabled={saving}>
              Pilih foto
            </Button>
            {photoPreview ? (
              <Button variant="ghost" icon="trash" size="sm" onClick={removeSelectedPhoto} disabled={saving}>
                Hapus foto
              </Button>
            ) : null}
          </div>
          {photo ? <span className="profile-photo-pending">Foto baru siap disimpan</span> : null}
          {photoError ? <Alert tone="error">{photoError}</Alert> : null}
          <p className="profile-photo-hint">
            Foto otomatis dipotong persegi, dikompres, dan disimpan privat di Drive. Format apa pun yang dapat dibaca browser, maksimal 8 MB.
          </p>
          <div className="profile-security-card">
            <span className="profile-security-icon"><Icon name="key" size={20} /></span>
            <strong>Keamanan akun</strong>
            <p>Ganti PIN 6 digit secara berkala. Sesi di perangkat lain akan dikeluarkan setelah PIN diganti.</p>
            <Link to="/ganti-pin" className="btn btn-outline btn-sm"><Icon name="key" size={16} /><span>Ubah PIN</span></Link>
          </div>
        </section>

        <form className="card profile-form" onSubmit={handleSubmit} noValidate>
          <div className="card-heading">
            <div>
              <span className="eyebrow">Data akun</span>
              <h2>Identitas Anda</h2>
              <p>Nama dan email dipakai untuk notifikasi dan tampilan di aplikasi.</p>
            </div>
            <Badge tone={user.peran.includes('admin') ? 'pink' : user.peran.includes('kepala') ? 'green' : 'neutral'}>{roleLabel(user.peran)}</Badge>
          </div>
          <Field label="Nama lengkap" htmlFor="profile-nama" required error={fieldErrors.nama}>
            <input id="profile-nama" className="input" value={nama} onChange={(event) => setNama(event.target.value)} maxLength={80} disabled={saving} autoComplete="name" />
          </Field>
          <Field label="Email" htmlFor="profile-email" required error={fieldErrors.email} hint="Dipakai untuk notifikasi pengajuan dan pengingat absensi.">
            <input id="profile-email" className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={160} disabled={saving} autoComplete="email" />
          </Field>
          <Field label="Username" htmlFor="profile-username" hint="Username tidak dapat diubah. Hubungi Admin bila perlu diganti.">
            <input id="profile-username" className="input" value={user.username} disabled readOnly />
          </Field>
          <div className="profile-role-row">
            <span><strong>Peran dasar</strong><small>Karyawan selalu aktif</small></span>
            <Badge tone="green">Karyawan</Badge>
          </div>
          {user.peran.length > 0 ? (
            <div className="profile-role-row">
              <span><strong>Peran tambahan</strong><small>Diberikan oleh Admin</small></span>
              <Badge tone="pink">{user.peran.includes('kepala') ? 'Kepala klinik' : ''}{user.peran.length > 1 ? ' · ' : ''}{user.peran.includes('admin') ? 'Admin' : ''}</Badge>
            </div>
          ) : null}
          <div className="profile-form-actions">
            <Button type="submit" size="lg" icon="save" loading={saving}>
              {saving ? 'Menyimpan profil…' : 'Simpan perubahan'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
