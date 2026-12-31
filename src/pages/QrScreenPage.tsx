import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Alert, Brand, Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import { formatClock } from '../lib/format';

interface ScreenQrResponse {
  token: string;
  waktuServer: number;
  berlakuSampai: number;
  intervalDetik: number;
  lokasi: { id: string; nama: string };
}

export function QrScreenPage() {
  const { lokasiId = '' } = useParams();
  const { settings } = useAuth();
  const { showToast } = useToast();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const [data, setData] = useState<ScreenQrResponse | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [serverNow, setServerNow] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let current: ScreenQrResponse | null = null;
    let offset = 0;
    let inFlight = false;
    let lastAttempt = 0;
    const tokenUrlCache = new Map<string, string>();

    const loadToken = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      lastAttempt = Date.now();
      setRefreshing(true);
      try {
        const response = await api<ScreenQrResponse>('qr.screenToken', { lokasiId });
        if (cancelled) return;
        offset = response.waktuServer - Date.now();
        current = response;
        setData(response);
        setServerNow(Date.now() + offset);
        setError('');
        let url = tokenUrlCache.get(response.token) || '';
        if (!url) {
          url = await QRCode.toDataURL(response.token, {
            width: 520,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#24312c', light: '#ffffff' },
          });
          tokenUrlCache.clear();
          tokenUrlCache.set(response.token, url);
        }
        if (cancelled) return;
        setQrUrl(url);
        setLoading(false);
      } catch (caught) {
        if (cancelled) return;
        setError(errorText(caught, 'QR layar belum dapat dimuat. Mencoba menyambung ulang…'));
        current = null;
        setQrUrl('');
        setLoading(false);
      } finally {
        inFlight = false;
        if (!cancelled) setRefreshing(false);
      }
    };

    const tick = () => {
      const now = Date.now();
      setServerNow(now + offset);
      if (current) {
        const remaining = current.berlakuSampai - (now + offset);
        setCountdown(Math.max(0, Math.ceil(remaining / 1000)));
      } else {
        setCountdown(0);
      }
      const expired = !current || current.berlakuSampai <= now + offset;
      if (expired && now - lastAttempt > 5_000) void loadToken();
    };

    void loadToken();
    const timer = window.setInterval(tick, 250);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [lokasiId, reloadKey]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      showToast('Mode layar penuh tidak tersedia di browser ini.', 'error');
    }
  };

  const isFresh = Boolean(qrUrl && data && countdown > 0);
  const interval = data?.intervalDetik || settings?.qrRotasiDetik || 30;
  const progress = isFresh ? Math.max(0, Math.min(100, (countdown / interval) * 100)) : 0;

  return (
    <div className="qr-screen-page">
      <header className="qr-screen-top">
        <Brand />
        <div className="qr-screen-top-actions">
          <span className="qr-screen-clock"><Icon name="clock" size={17} /> {serverNow ? formatClock(serverNow, timezone, true) : '--:--:--'} {timezone}</span>
          <Button variant="soft" size="sm" icon="qr" onClick={() => void toggleFullscreen()}>
            {fullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
          </Button>
          <Link to="/admin/lokasi" className="btn btn-ghost btn-sm"><Icon name="chevronLeft" size={16} /><span>Kembali</span></Link>
        </div>
      </header>

      <main className="qr-kiosk-wrap">
        <div className="qr-kiosk-card card">
          <div className="qr-kiosk-heading">
            <span className="eyebrow">QR layar · absensi resmi</span>
            <h1>{data?.lokasi.nama || 'QR layar klinik'}</h1>
          <p>Pindai dari beranda <strong>Absen Studio</strong>, lalu ikuti verifikasi lokasi di aplikasi.</p>
          </div>
          <div className="qr-kiosk-frame">
            {isFresh ? (
              <img src={qrUrl} alt={`QR layar absensi ${data?.lokasi.nama || 'klinik'}`} className="qr-kiosk-image" />
            ) : (
              <div className="qr-kiosk-expired">
                {loading || refreshing ? (
                  <><span className="spinner" aria-hidden="true" /><strong>Menyiapkan QR baru…</strong></>
                ) : (
                  <><Icon name="alert" size={32} /><strong>QR belum tersedia</strong><span>{error || 'Menunggu koneksi ke server…'}</span></>
                )}
              </div>
            )}
            {isFresh && refreshing ? <div className="qr-kiosk-loading"><span className="spinner spinner-sm" aria-hidden="true" /></div> : null}
          </div>
          <div className="qr-kiosk-timer">
            <div className="qr-kiosk-count">
              <span className={countdown <= 5 ? 'is-urgent' : ''}>{isFresh ? countdown : '—'}</span>
              <small>detik</small>
            </div>
            <div className="qr-kiosk-progress-wrap">
              <div className="qr-kiosk-progress"><span style={{ width: `${progress}%` }} /></div>
              <p>QR berganti otomatis setiap <strong>{interval} detik</strong>. Jangan gunakan tangkapan layar QR lama.</p>
            </div>
          </div>
          {error ? (
            <div className="qr-kiosk-error">
              <Alert tone="warning">{error} <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi sekarang</button></Alert>
            </div>
          ) : null}
        </div>

        <aside className="qr-kiosk-guide">
          <div className="qr-guide-item">
            <span>1</span>
            <div><strong>Buka beranda aplikasi</strong><p>Pastikan Anda sudah masuk dengan akun sendiri.</p></div>
          </div>
          <div className="qr-guide-item">
            <span>2</span>
            <div><strong>Tekan tombol absen besar</strong><p>Pilih Absen Masuk atau Absen Pulang sesuai jadwal.</p></div>
          </div>
          <div className="qr-guide-item">
            <span>3</span>
            <div><strong>Pindai QR ini</strong><p>Izinkan kamera dan lokasi, lalu ambil selfie langsung.</p></div>
          </div>
          <div className="qr-guide-note">
            <Icon name="shield" size={18} />
            <span>QR ini hanya berlaku di lokasi klinik dan akan kedaluwarsa dalam hitungan detik.</span>
          </div>
        </aside>
      </main>
      <footer className="qr-screen-footer">
        <span><Icon name="lock" size={14} /> Tampilan QR hanya untuk Admin yang sudah masuk.</span>
        <span>{refreshing ? 'Menyegarkan QR…' : isFresh ? 'QR aktif' : 'QR tidak aktif'}</span>
      </footer>
    </div>
  );
}
