import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Alert, Badge, Button, cx, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { ApiError, api, errorText } from '../lib/api';
import { formatTime, statusTone } from '../lib/format';
import {
  captureCanvasFromVideo,
  compressCanvasToJpeg,
  type CompressedSelfie,
} from '../lib/image';
import type { AttendanceMethod, MeResponse, PrepareResponse, SubmitResponse } from '../types';

type Stage = 'scan' | 'checking' | 'selfie' | 'done';

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Izin kamera ditolak. Buka ikon kunci/pengaturan situs di browser, izinkan kamera, lalu tekan Coba lagi.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Kamera tidak ditemukan di perangkat ini. Gunakan HP atau komputer yang memiliki kamera.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi kamera lain lalu tekan Coba lagi.';
  }
  return 'Kamera tidak dapat dibuka. Pastikan situs dibuka melalui HTTPS dan izin kamera diberikan.';
}

function geolocationErrorMessage(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? Number((error as { code: unknown }).code)
      : 0;
  if (code === 1) {
    return 'Izin lokasi ditolak. Izinkan lokasi untuk situs ini di pengaturan browser, lalu coba lagi.';
  }
  if (code === 3) {
    return 'Lokasi belum ditemukan. Pastikan GPS aktif, berada di area terbuka, lalu coba lagi.';
  }
  return 'Lokasi tidak tersedia. Aktifkan layanan lokasi perangkat lalu coba lagi.';
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Browser ini tidak mendukung layanan lokasi. Gunakan browser lain.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 22_000,
      maximumAge: 0,
    });
  });
}

export function AttendanceFlowPage() {
  const [searchParams] = useSearchParams();
  const jenis = searchParams.get('jenis') === 'pulang' ? 'pulang' : 'masuk';
  const { settings } = useAuth();
  const { showToast } = useToast();
  const timezone = settings?.zonaWaktu || 'Asia/Jakarta';

  const [method, setMethod] = useState<AttendanceMethod | null>(null);
  const [stage, setStage] = useState<Stage>('scan');
  const [cameraError, setCameraError] = useState('');
  const [cameraStarting, setCameraStarting] = useState(true);
  const [cameraRestart, setCameraRestart] = useState(0);
  const [qrError, setQrError] = useState('');
  const [qrErrorCode, setQrErrorCode] = useState('');
  const [selfie, setSelfie] = useState<CompressedSelfie | null>(null);
  const [selfieError, setSelfieError] = useState('');
  const [selfieStarting, setSelfieStarting] = useState(false);
  const [selfieRestart, setSelfieRestart] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [submitErrorCode, setSubmitErrorCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResponse | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfieVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const selfieStreamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const onDecodedRef = useRef<(token: string) => void>(() => undefined);

  useEffect(() => {
    let active = true;
    api<MeResponse>('auth.me')
      .then((response) => {
        if (!active) return;
        const nextMethod: AttendanceMethod = response.settings.metodeAbsensi === 'selfie' ? 'selfie' : 'qr';
        setMethod(nextMethod);
        setStage(nextMethod === 'selfie' ? 'selfie' : 'scan');
      })
      .catch(() => {
        if (!active) return;
        const nextMethod: AttendanceMethod = settings?.metodeAbsensi === 'selfie' ? 'selfie' : 'qr';
        setMethod(nextMethod);
        setStage(nextMethod === 'selfie' ? 'selfie' : 'scan');
      });
    return () => {
      active = false;
    };
  }, [settings?.metodeAbsensi]);

  const handleDecoded = useCallback(
    async (qrToken: string) => {
      setStage('checking');
      setQrError('');
      setQrErrorCode('');
      let position: GeolocationPosition;
      try {
        position = await getPosition();
      } catch (caught) {
        busyRef.current = false;
        setQrError(geolocationErrorMessage(caught));
        setQrErrorCode('LOKASI');
        setStage('scan');
        return;
      }
      try {
        const response = await api<PrepareResponse>('attendance.prepare', {
          jenis,
          qrToken,
          lintang: position.coords.latitude,
          bujur: position.coords.longitude,
        });
        const submitted = await api<SubmitResponse>('attendance.submit', {
          tantangan: response.tantangan,
        });
        setResult(submitted);
        setStage('done');
        showToast(submitted.pesan, 'success');
      } catch (caught) {
        busyRef.current = false;
        setQrError(errorText(caught, 'QR atau lokasi tidak dapat diverifikasi. Silakan coba lagi.'));
        setQrErrorCode(caught instanceof ApiError ? caught.code : '');
        setStage('scan');
      }
    },
    [jenis, showToast],
  );
  onDecodedRef.current = (token: string) => {
    void handleDecoded(token);
  };

  // Kamera pemindai QR (kamera belakang).
  useEffect(() => {
    if (method !== 'qr' || stage !== 'scan') return;
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let interval = 0;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    busyRef.current = false;
    setCameraStarting(true);
    setCameraError('');

    const checkFrame = () => {
      if (cancelled || busyRef.current || video.readyState < 2 || !video.videoWidth) return;
      if (!context) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
      if (code?.data) {
        busyRef.current = true;
        onDecodedRef.current(code.data);
      }
    };

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Browser tidak mendukung akses kamera. Buka melalui Chrome, Safari, atau Edge terbaru.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (cancelled) {
          stopStream(stream);
          return;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraStarting(false);
        interval = window.setInterval(checkFrame, 260);
      } catch (error) {
        if (cancelled) return;
        setCameraStarting(false);
        setCameraError(
          error instanceof Error && !(error instanceof DOMException)
            ? error.message
            : cameraErrorMessage(error),
        );
      }
    };
    void start();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      stopStream(stream);
      streamRef.current = null;
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [method, stage, cameraRestart]);

  // Kamera selfie langsung (kamera depan).
  useEffect(() => {
    if (method !== 'selfie' || stage !== 'selfie' || selfie) return;
    const video = selfieVideoRef.current;
    if (!video) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    setSelfieStarting(true);
    setSelfieError('');
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Browser tidak mendukung akses kamera. Buka melalui Chrome, Safari, atau Edge terbaru.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 1080 },
            height: { ideal: 1080 },
          },
        });
        if (cancelled) {
          stopStream(stream);
          return;
        }
        selfieStreamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setSelfieStarting(false);
      } catch (error) {
        if (cancelled) return;
        setSelfieStarting(false);
        setSelfieError(
          error instanceof Error && !(error instanceof DOMException)
            ? error.message
            : cameraErrorMessage(error),
        );
      }
    };
    void start();
    return () => {
      cancelled = true;
      stopStream(stream);
      selfieStreamRef.current = null;
      if (video.srcObject === stream) video.srcObject = null;
    };
  }, [method, stage, selfie, selfieRestart]);

  // Membersihkan kamera saat halaman ditinggalkan.
  useEffect(
    () => () => {
      stopStream(streamRef.current);
      stopStream(selfieStreamRef.current);
    },
    [],
  );

  const captureSelfie = () => {
    const video = selfieVideoRef.current;
    setSelfieError('');
    try {
      if (!video) throw new Error('Kamera belum siap. Coba lagi.');
      const source = captureCanvasFromVideo(video);
      const compressed = compressCanvasToJpeg(source, 1080, 450_000);
      setSelfie(compressed);
      selfieStreamRef.current?.getTracks().forEach((track) => track.stop());
      selfieStreamRef.current = null;
    } catch (caught) {
      setSelfieError(errorText(caught, 'Foto belum berhasil diambil. Coba lagi.'));
    }
  };

  const retakeSelfie = () => {
    setSelfie(null);
    setSubmitError('');
    setSubmitErrorCode('');
    setSelfieRestart((value) => value + 1);
  };

  const submitSelfie = async () => {
    if (!selfie) return;
    setSubmitting(true);
    setSubmitError('');
    setSubmitErrorCode('');
    try {
      let position: GeolocationPosition;
      try {
        position = await getPosition();
      } catch (caught) {
        setSubmitError(geolocationErrorMessage(caught));
        setSubmitErrorCode('LOKASI');
        return;
      }
      const prepared = await api<PrepareResponse>('attendance.prepare', {
        jenis,
        lintang: position.coords.latitude,
        bujur: position.coords.longitude,
      });
      const response = await api<SubmitResponse>('attendance.submit', {
        tantangan: prepared.tantangan,
        fotoBase64: selfie.base64,
      });
      setResult(response);
      setStage('done');
      showToast(response.pesan, 'success');
    } catch (caught) {
      setSubmitError(errorText(caught, 'Absensi belum berhasil dikirim. Silakan coba lagi.'));
      setSubmitErrorCode(caught instanceof ApiError ? caught.code : '');
    } finally {
      setSubmitting(false);
    }
  };

  const steps =
    method === 'selfie'
      ? [{ key: 'selfie', label: 'Ambil selfie' }, { key: 'done', label: 'Selesai' }]
      : [{ key: 'scan', label: 'Pindai QR' }, { key: 'done', label: 'Selesai' }];
  const activeStep = stage === 'done' ? 'done' : method === 'selfie' ? 'selfie' : 'scan';
  const stepIndex = Math.max(0, steps.findIndex((step) => step.key === activeStep));
  const stepNumber = Math.min(stepIndex + 1, steps.length);
  const alreadyRecorded = submitErrorCode === 'SUDAH_ABSEN' || submitErrorCode === 'SUDAH_SELESAI';

  if (method === null) {
    return (
      <div className="card">
        <Spinner label="Memeriksa pengaturan absensi…" />
      </div>
    );
  }

  return (
    <div className="page-stack attendance-flow">
      <div className="flow-head">
        <Link to="/" className="btn btn-ghost btn-sm"><Icon name="chevronLeft" size={17} /> Beranda</Link>
        <div className="flow-title-wrap">
          <div className="eyebrow">Absensi resmi klinik</div>
          <h1>{jenis === 'masuk' ? 'Absen masuk' : 'Absen pulang'}</h1>
        </div>
        <div className="flow-step-count">{stepNumber} / {steps.length}</div>
      </div>

      <ol className="flow-steps" aria-label="Tahapan absensi">
        {steps.map((step, index) => {
          const state = stepIndex > index ? 'done' : stepIndex === index ? 'active' : 'next';
          return (
            <li key={step.key} className={cx('flow-step', `is-${state}`)}>
              <span className="flow-step-number">{state === 'done' ? <Icon name="check" size={16} /> : index + 1}</span>
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>

      {stage === 'done' && result ? (
        <section className="flow-result card">
          <div className="success-burst" aria-hidden="true">
            <span className="success-ring"><Icon name="check" size={54} /></span>
          </div>
          <div className="eyebrow">Tercatat oleh server</div>
          <h2>{jenis === 'masuk' ? 'Absen masuk berhasil!' : 'Absen pulang berhasil!'}</h2>
          <p className="flow-result-message">{result.pesan}</p>
          <div className="result-summary">
            <div>
              <span>Shift</span>
              <strong>{result.absensi.shiftNama || '-'}</strong>
              <small>{result.absensi.tanggal}</small>
            </div>
            <div>
              <span>Absen masuk</span>
              <strong>{result.absensi.masukPada ? formatTime(result.absensi.masukPada, timezone) : '—'}</strong>
              <small>{result.absensi.status}</small>
            </div>
            <div>
              <span>Absen pulang</span>
              <strong>{result.absensi.pulangPada ? formatTime(result.absensi.pulangPada, timezone) : '—'}</strong>
              <small>{result.absensi.pulangPada ? 'Tercatat' : 'Belum absen pulang'}</small>
            </div>
          </div>
          {result.absensi.rincian.length > 0 ? (
            <div className="result-badges">
              <Badge tone={statusTone(result.absensi.status)}>{result.absensi.status}</Badge>
              {result.absensi.rincian.map((item) => <Badge key={item} tone="neutral">{item}</Badge>)}
            </div>
          ) : null}
          <div className="flow-result-actions">
            <Link to="/" className="btn btn-primary btn-lg"><Icon name="home" size={19} /><span>Kembali ke beranda</span></Link>
            <Link to="/riwayat" className="btn btn-outline"><Icon name="history" size={18} /><span>Lihat riwayat</span></Link>
          </div>
        </section>
      ) : (
        <div className="flow-layout">
          <section className="flow-camera-card card">
            {method === 'selfie' && stage === 'selfie' ? (
              <>
                <div className="flow-card-head">
                  <div>
                    <span className="eyebrow">Langkah 1 dari 2 · Metode selfie</span>
                    <h2>Ambil selfie langsung</h2>
                  </div>
                  <Badge tone="green" icon="mapPin">Selfie + GPS</Badge>
                </div>
                <div className="selfie-stage">
                  {selfie ? (
                    <img src={selfie.dataUrl} alt="Pratinjau selfie yang akan dikirim" className="selfie-preview" />
                  ) : (
                    <>
                      <video
                        ref={selfieVideoRef}
                        className="camera-video selfie-video"
                        muted
                        playsInline
                        autoPlay
                        aria-label="Pratinjau kamera selfie"
                      />
                      <div className="selfie-face-guide" aria-hidden="true" />
                      {selfieStarting ? (
                        <div className="camera-overlay"><Spinner label="Membuka kamera depan…" /></div>
                      ) : null}
                      {selfieError ? (
                        <div className="camera-overlay camera-overlay-error">
                          <span className="camera-overlay-icon"><Icon name="alert" size={26} /></span>
                          <strong>Kamera belum dapat dipakai</strong>
                          <p>{selfieError}</p>
                          <Button variant="outline" icon="refresh" onClick={() => setSelfieRestart((value) => value + 1)}>
                            Coba lagi
                          </Button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
                <div className="selfie-hints">
                  <span><Icon name="user" size={15} /> Wajah terlihat jelas</span>
                  <span><Icon name="camera" size={15} /> Kamera depan</span>
                  <span><Icon name="shield" size={15} /> Foto dikompres sebelum dikirim</span>
                  <span><Icon name="mapPin" size={15} /> Lokasi diperiksa saat kirim</span>
                </div>
                {submitError ? (
                  <Alert tone={alreadyRecorded ? 'info' : 'error'}>
                    {submitError}
                    {alreadyRecorded ? (
                      <div className="mt-8"><Link to="/" className="btn btn-primary btn-sm">Lihat status di beranda</Link></div>
                    ) : null}
                  </Alert>
                ) : null}
                <div className="flow-actions">
                  {selfie ? (
                    <>
                      <Button variant="outline" icon="camera" onClick={retakeSelfie} disabled={submitting}>
                        Ulangi foto
                      </Button>
                      {!alreadyRecorded ? (
                        <Button size="lg" icon="checkCircle" loading={submitting} onClick={() => void submitSelfie()}>
                          {submitting ? 'Memeriksa lokasi & mengirim…' : 'Kirim absen'}
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <Button size="lg" icon="camera" block onClick={captureSelfie} disabled={selfieStarting || Boolean(selfieError)}>
                      Ambil foto selfie
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flow-card-head">
                  <div>
                    <span className="eyebrow">{stage === 'checking' ? 'Memeriksa & mencatat…' : 'Langkah 1 dari 2 · Metode QR'}</span>
                    <h2>{stage === 'checking' ? 'Memverifikasi QR, lokasi & mengirim' : 'Pindai QR di klinik'}</h2>
                  </div>
                  <Badge tone={jenis === 'masuk' ? 'green' : 'pink'}>
                    {jenis === 'masuk' ? 'Absen Masuk' : 'Absen Pulang'}
                  </Badge>
                </div>
                {qrError ? (
                  <Alert tone={qrErrorCode === 'QR_KEDALUWARSA' ? 'warning' : 'error'}>
                    {qrError}
                    {qrErrorCode === 'QR_KEDALUWARSA' ? ' Minta petugas menampilkan QR layar terbaru atau gunakan QR cetak.' : ''}
                  </Alert>
                ) : null}
                <div className="scanner-stage">
                  <video
                    ref={videoRef}
                    className="camera-video scanner-video"
                    muted
                    playsInline
                    autoPlay
                    aria-label="Kamera pemindai QR"
                  />
                  <div className="scanner-frame" aria-hidden="true">
                    <span className="scanner-corner tl" /><span className="scanner-corner tr" />
                    <span className="scanner-corner bl" /><span className="scanner-corner br" />
                    <span className="scanner-line" />
                  </div>
                  {cameraStarting && !cameraError && stage === 'scan' ? (
                    <div className="camera-overlay"><Spinner label="Membuka kamera belakang…" /></div>
                  ) : null}
                  {cameraError && stage === 'scan' ? (
                    <div className="camera-overlay camera-overlay-error">
                      <span className="camera-overlay-icon"><Icon name="camera" size={27} /></span>
                      <strong>Kamera belum dapat dipakai</strong>
                      <p>{cameraError}</p>
                      <Button variant="outline" icon="refresh" onClick={() => setCameraRestart((value) => value + 1)}>
                        Coba lagi
                      </Button>
                    </div>
                  ) : null}
                  {stage === 'checking' ? (
                    <div className="camera-overlay checking-overlay">
                      <span className="checking-icon"><Icon name="mapPin" size={30} /></span>
                      <strong>Memeriksa QR, lokasi, lalu mencatat absensi…</strong>
                      <p>Pastikan Anda berada di area klinik dan izin lokasi aktif. Jangan tutup halaman ini.</p>
                      <span className="spinner" aria-hidden="true" />
                    </div>
                  ) : null}
                </div>
                <p className="scanner-caption">
                  <Icon name="info" size={15} />
                  Arahkan kamera ke QR layar atau QR cetak. QR layar berganti setiap {settings?.qrRotasiDetik || 30} detik.
                </p>
              </>
            )}
          </section>

          <aside className="flow-guide card">
            <div className="flow-guide-icon"><Icon name="sparkles" size={24} /></div>
            <h3>Supaya absensi lancar</h3>
            <ul className="guide-list">
              {method === 'selfie' ? (
                <li><span><Icon name="camera" size={18} /></span><div><strong>Ambil selfie langsung dari kamera</strong><p>Gunakan kamera depan. Foto dikompres otomatis, lalu lokasi diperiksa server saat Anda menekan Kirim absen.</p></div></li>
              ) : (
                <li><span><Icon name="qr" size={18} /></span><div><strong>Pindai QR resmi klinik</strong><p>QR layar berganti setiap 30 detik, sedangkan QR cetak tetap berlaku sampai dibuat ulang Admin. Lokasi diperiksa sebelum absensi dikirim.</p></div></li>
              )}
              <li><span><Icon name="mapPin" size={18} /></span><div><strong>Verifikasi lokasi di server</strong><p>Pastikan GPS aktif dan Anda berada dalam radius lokasi klinik. Mode selfie memakai lokasi aktif terdekat yang radiusnya cocok.</p></div></li>
              {method === 'selfie' ? (
                <li><span><Icon name="qr" size={18} /></span><div><strong>Tanpa pindai QR</strong><p>Admin mengaktifkan metode Selfie. Anda tidak perlu memindai QR layar atau QR cetak.</p></div></li>
              ) : (
                <li><span><Icon name="camera" size={18} /></span><div><strong>Tanpa selfie</strong><p>Admin mengaktifkan metode QR. Anda tidak perlu mengambil foto selfie; cukup pindai QR dan izinkan lokasi.</p></div></li>
              )}
              <li><span><Icon name="shield" size={18} /></span><div><strong>Absen ganda dicegah</strong><p>Setiap shift hanya memiliki satu catatan masuk dan satu catatan pulang.</p></div></li>
            </ul>
            <div className="flow-guide-note">
              <Icon name="lock" size={16} />
              <span>{method === 'selfie' ? 'Jangan bagikan foto selfie atau data lokasi Anda kepada orang lain.' : 'Jangan bagikan QR atau data lokasi Anda kepada orang lain.'}</span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
