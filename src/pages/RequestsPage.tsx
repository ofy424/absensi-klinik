import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FilePreviewModal, type PreviewFile } from '../components/FilePreviewModal';
import { Icon, type IconName } from '../components/Icon';
import { useToast } from '../components/Toast';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Spinner,
  cx,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import {
  formatDateLong,
  formatDateTime,
  HISTORY_ACTION_LABEL,
  REQUEST_STATUS_LABEL,
  REQUEST_TYPE_LABEL,
  statusTone,
} from '../lib/format';
import type { RequestView, RequestsResponse, Timezone } from '../types';

type TabKey = 'saya' | 'perlu' | 'semua';

const TYPE_ICON: Record<string, IconName> = {
  cuti: 'calendar',
  izin: 'file',
  sakit: 'file',
  tukar: 'users',
  koreksi: 'clock',
};

function RequestSummary({ request }: { request: RequestView }) {
  const { data } = request;
  if (request.jenis === 'cuti' || request.jenis === 'izin' || request.jenis === 'sakit') {
    return (
      <div className="request-info-grid">
        <div>
          <span>Tanggal</span>
          <strong>{formatDateLong(data.tanggalMulai || '')}</strong>
          <small>s.d. {formatDateLong(data.tanggalSelesai || '')}</small>
        </div>
        <div>
          <span>Jumlah hari kerja</span>
          <strong>{data.jumlahHari || 0} hari</strong>
          <small>Hari libur tidak dihitung</small>
        </div>
        <div>
          <span>Karyawan pengganti</span>
          <strong>{request.pengganti?.nama || '—'}</strong>
          <small>{request.pengganti ? 'Pengganti shift Pagi mendapat Full Day (Pagi + Sore)' : 'Tidak wajib untuk shift Pagi'}</small>
        </div>
      </div>
    );
  }
  if (request.jenis === 'tukar') {
    return (
      <div className="swap-preview">
        <div className="swap-side">
          <span>Jadwal {request.pemohon.nama}</span>
          <strong>{request.jadwalSaya?.shiftNama || '-'}</strong>
          <small>{request.jadwalSaya ? `${formatDateLong(request.jadwalSaya.tanggal)} · ${request.jadwalSaya.jamMasuk}–${request.jadwalSaya.jamPulang}` : '-'}</small>
        </div>
        <span className="swap-icon"><Icon name="refresh" size={19} /></span>
        <div className="swap-side">
          <span>Jadwal {request.rekan?.nama || 'rekan'}</span>
          <strong>{request.jadwalRekan?.shiftNama || '-'}</strong>
          <small>{request.jadwalRekan ? `${formatDateLong(request.jadwalRekan.tanggal)} · ${request.jadwalRekan.jamMasuk}–${request.jadwalRekan.jamPulang}` : '-'}</small>
        </div>
      </div>
    );
  }
  return (
    <div className="request-info-grid">
      <div>
        <span>Tanggal koreksi</span>
        <strong>{formatDateLong(data.tanggal || '')}</strong>
      </div>
      <div>
        <span>Jam masuk</span>
        <strong>{data.jamMasuk || '—'}</strong>
        <small>{data.jamMasuk ? 'Diusulkan untuk dicatat' : 'Tidak diubah'}</small>
      </div>
      <div>
        <span>Jam pulang</span>
        <strong>{data.jamPulang || '—'}</strong>
        <small>{data.jamPulang ? 'Diusulkan untuk dicatat' : 'Tidak diubah'}</small>
      </div>
    </div>
  );
}

function RequestTimeline({ request, timezone }: { request: RequestView; timezone: Timezone }) {
  return (
    <ol className="request-timeline">
      {request.riwayat.map((item, index) => (
        <li key={`${item.waktu}-${index}`}>
          <span className={cx('timeline-dot', item.aksi === 'ditolak' ? 'is-red' : item.aksi === 'dibatalkan' ? 'is-gray' : 'is-green')}>
            <Icon name={item.aksi === 'ditolak' ? 'close' : item.aksi === 'dibatalkan' ? 'close' : 'check'} size={12} />
          </span>
          <div>
            <strong>{HISTORY_ACTION_LABEL[item.aksi] || item.aksi}</strong>
            <span>{item.nama} · {formatDateTime(item.waktu, timezone)}</span>
            {item.catatan ? <p>“{item.catatan}”</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function latestNote(request: RequestView): string {
  for (let index = request.riwayat.length - 1; index >= 0; index -= 1) {
    if (request.riwayat[index].catatan) return request.riwayat[index].catatan;
  }
  return '';
}

function RequestCard({
  request,
  isHead,
  onDetail,
  onPreview,
  onDecide,
  onCancel,
}: {
  request: RequestView;
  isHead: boolean;
  onDetail: () => void;
  onPreview: (file: PreviewFile) => void;
  onDecide: (aksi: 'setujui' | 'tolak') => void;
  onCancel: () => void;
}) {
  const note = latestNote(request);
  const showRequester = isHead;
  return (
    <article className="request-card card">
      <div className="request-card-head">
        <span className={cx('request-type-icon', `type-${request.jenis}`)}>
          <Icon name={TYPE_ICON[request.jenis] || 'clipboard'} size={21} />
        </span>
        <div className="request-card-title">
          <span className="eyebrow">
            {REQUEST_TYPE_LABEL[request.jenis] || request.jenis}
            {showRequester ? ` · ${request.pemohon.nama}` : ''}
          </span>
          <h3>
            {request.jenis === 'cuti' ? 'Pengajuan cuti' : request.jenis === 'izin' ? 'Pengajuan izin' : request.jenis === 'sakit' ? 'Pengajuan sakit' : request.jenis === 'tukar' ? `Tukar shift dengan ${request.rekan?.nama || 'rekan'}` : 'Koreksi lupa absen'}
          </h3>
        </div>
        <Badge tone={statusTone(request.status)}>{REQUEST_STATUS_LABEL[request.status] || request.status}</Badge>
      </div>
      <RequestSummary request={request} />
      <div className="request-reason">
        <span>Alasan</span>
        <p>{request.alasan}</p>
      </div>
      {note ? (
        <div className="request-note">
          <Icon name="info" size={16} />
          <span><strong>Catatan terbaru:</strong> {note}</span>
        </div>
      ) : null}
      {request.tahapSaya ? (
        <div className="request-stage-note">
          <Icon name="clock" size={16} />
          {request.tahapSaya === 'rekan'
            ? 'Menunggu persetujuan Anda sebagai rekan kerja. Setelah Anda setujui, pengajuan diteruskan ke Kepala klinik.'
      : 'Menunggu persetujuan Anda sebagai Kepala klinik atau Admin.'}
        </div>
      ) : null}
      <div className="request-card-foot">
        <div className="request-card-links">
          <button type="button" className="link-button" onClick={onDetail}>Lihat detail</button>
          {request.lampiran && !request.lampiran.dihapus ? (
            <button type="button" className="link-button" onClick={() => onPreview({ id: request.lampiran!.id, nama: request.lampiran!.nama, mime: request.lampiran!.mime })}>
              <Icon name="file" size={15} /> Lihat surat
            </button>
          ) : request.lampiran?.dihapus ? (
            <span className="file-deleted"><Icon name="trash" size={14} /> Surat telah dihapus karena retensi</span>
          ) : null}
        </div>
        <div className="request-card-actions">
          {request.bisaBatalkan ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>Batalkan</Button>
          ) : null}
          {request.bisaSetujui ? (
            <>
              <Button variant="outline" size="sm" icon="xCircle" onClick={() => onDecide('tolak')}>Tolak</Button>
              <Button size="sm" icon="checkCircle" onClick={() => onDecide('setujui')}>Setujui</Button>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function RequestsPage() {
  const { user, settings } = useAuth();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const isHead = Boolean(user?.peran.includes('kepala') || user?.peran.includes('admin'));
  const parseTab = useCallback((): TabKey => {
    const requested = searchParams.get('tab');
    if (requested === 'perlu') return 'perlu';
    if (requested === 'semua' && isHead) return 'semua';
    return 'saya';
  }, [searchParams, isHead]);
  const [tab, setTab] = useState<TabKey>(() => parseTab());
  const [data, setData] = useState<RequestsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [detail, setDetail] = useState<RequestView | null>(null);
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const [decision, setDecision] = useState<{ request: RequestView; aksi: 'setujui' | 'tolak' } | null>(null);
  const [catatan, setCatatan] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<RequestView | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  useEffect(() => {
    setTab(parseTab());
  }, [parseTab]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<RequestsResponse>('requests.list')
      .then((response) => {
        if (!active) return;
        setData(response);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Pengajuan belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const requests = data?.pengajuan || [];
  const own = useMemo(() => requests.filter((req) => req.pemohon.id === user?.id), [requests, user?.id]);
  const need = useMemo(() => requests.filter((req) => req.bisaSetujui), [requests]);
  const counts: Record<TabKey, number> = { saya: own.length, perlu: need.length, semua: requests.length };
  const tabs: { key: TabKey; label: string; count: number }[] = [
    { key: 'saya', label: 'Pengajuan saya', count: counts.saya },
    { key: 'perlu', label: 'Perlu persetujuan', count: counts.perlu },
    ...(isHead ? [{ key: 'semua' as TabKey, label: 'Semua', count: counts.semua }] : []),
  ];
  const visible = tab === 'saya' ? own : tab === 'perlu' ? need : requests;

  const changeTab = (nextTab: TabKey) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'saya') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const openDecision = (request: RequestView, aksi: 'setujui' | 'tolak') => {
    setDecision({ request, aksi });
    setCatatan('');
    setDecisionError('');
  };

  const submitDecision = async () => {
    if (!decision) return;
    if (decision.aksi === 'tolak' && catatan.trim().length < 3) {
      setDecisionError('Tuliskan alasan penolakan minimal 3 karakter agar pemohon memahami keputusannya.');
      return;
    }
    setDeciding(true);
    setDecisionError('');
    try {
      const response = await api<{ pesan: string }>('requests.decide', {
        id: decision.request.id,
        aksi: decision.aksi,
        catatan: catatan.trim(),
      });
      showToast(response.pesan, 'success');
      setDecision(null);
      setDetail(null);
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setDecisionError(errorText(caught, 'Keputusan belum dapat disimpan.'));
    } finally {
      setDeciding(false);
    }
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    setCancelError('');
    try {
      const response = await api<{ pesan: string }>('requests.cancel', { id: cancelTarget.id });
      showToast(response.pesan, 'success');
      setCancelTarget(null);
      setDetail(null);
      setReloadKey((value) => value + 1);
    } catch (caught) {
      setCancelError(errorText(caught, 'Pengajuan belum dapat dibatalkan.'));
    } finally {
      setCancelling(false);
    }
  };

  const renderCard = (request: RequestView) => (
    <RequestCard
      key={request.id}
      request={request}
      isHead={isHead}
      onDetail={() => setDetail(request)}
      onPreview={setPreview}
      onDecide={(aksi) => openDecision(request, aksi)}
      onCancel={() => { setCancelTarget(request); setCancelError(''); }}
    />
  );

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Cuti, izin, tukar shift & koreksi"
        title="Pengajuan"
        subtitle={isHead ? 'Tinjau pengajuan tim dan pantau riwayat pengajuan Anda sendiri.' : 'Ajukan cuti, izin, sakit, tukar shift, atau koreksi lupa absen lalu pantau statusnya.'}
        actions={
          <Link to="/pengajuan/baru" className="btn btn-primary btn-md">
            <Icon name="plus" size={18} /><span>Pengajuan baru</span>
          </Link>
        }
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi</button>
        </Alert>
      ) : null}
      <div className="segmented request-tabs" role="tablist" aria-label="Kelompok pengajuan">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={cx('segment', tab === item.key && 'is-active')}
            onClick={() => changeTab(item.key)}
          >
            {item.label}
            <span className="segment-count">{item.count}</span>
          </button>
        ))}
      </div>

      {isHead && tab === 'perlu' ? (
        <div className="approval-guide card">
          <div className="approval-guide-item">
            <span>1</span><div><strong>Tinjau bukti & jadwal</strong><small>Periksa tanggal, alasan, dan surat bila ada.</small></div>
          </div>
          <Icon name="arrowRight" size={18} />
          <div className="approval-guide-item">
            <span>2</span><div><strong>Setujui atau tolak</strong><small>Keputusan tercatat lengkap dengan nama Anda.</small></div>
          </div>
          <Icon name="arrowRight" size={18} />
          <div className="approval-guide-item">
            <span>3</span><div><strong>Data otomatis diperbarui</strong><small>Jadwal, absensi, dan kuota cuti mengikuti keputusan.</small></div>
          </div>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="card"><Spinner label="Memuat pengajuan…" /></div>
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={tab === 'perlu' ? 'checkCircle' : 'clipboard'}
            title={tab === 'perlu' ? 'Tidak ada yang menunggu persetujuan' : tab === 'semua' ? 'Belum ada pengajuan' : 'Belum ada pengajuan dari Anda'}
            text={tab === 'saya' ? 'Mulai dengan membuat pengajuan cuti, izin, sakit, tukar shift, atau koreksi lupa absen.' : 'Semua pengajuan yang relevan akan tampil di sini.'}
            action={tab === 'saya' ? <Link to="/pengajuan/baru" className="btn btn-primary btn-md"><Icon name="plus" size={18} /><span>Buat pengajuan</span></Link> : undefined}
          />
        </div>
      ) : (
        <div className="request-list">{visible.map(renderCard)}</div>
      )}

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `${REQUEST_TYPE_LABEL[detail.jenis] || detail.jenis} · ${detail.pemohon.nama}` : 'Detail pengajuan'}
        subtitle={detail ? `Diajukan ${formatDateTime(detail.dibuatPada, timezone)}` : undefined}
        size="lg"
        footer={
          <div className="modal-actions split">
            <Button variant="ghost" onClick={() => setDetail(null)}>Tutup</Button>
            {detail ? (
              <div className="modal-action-group">
                {detail.bisaBatalkan ? (
                  <Button variant="ghost" onClick={() => { setCancelTarget(detail); setCancelError(''); setDetail(null); }}>Batalkan pengajuan</Button>
                ) : null}
                {detail.bisaSetujui ? (
                  <>
                    <Button variant="outline" icon="xCircle" onClick={() => { openDecision(detail, 'tolak'); setDetail(null); }}>Tolak</Button>
                    <Button icon="checkCircle" onClick={() => { openDecision(detail, 'setujui'); setDetail(null); }}>Setujui</Button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        }
      >
        {detail ? (
          <div className="request-detail">
            <div className="request-detail-head">
              <Badge tone={statusTone(detail.status)}>{REQUEST_STATUS_LABEL[detail.status] || detail.status}</Badge>
              {detail.lampiran && !detail.lampiran.dihapus ? (
                <button type="button" className="link-button" onClick={() => setPreview({ id: detail.lampiran!.id, nama: detail.lampiran!.nama, mime: detail.lampiran!.mime })}>
                  <Icon name="file" size={15} /> Lihat {detail.lampiran.nama}
                </button>
              ) : null}
            </div>
            <RequestSummary request={detail} />
            <div className="request-reason">
              <span>Alasan pengajuan</span>
              <p>{detail.alasan || 'Tidak dicantumkan.'}</p>
            </div>
            <div className="request-detail-section">
              <h3>Riwayat keputusan</h3>
              <RequestTimeline request={detail} timezone={timezone} />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(decision)}
        onClose={() => { if (!deciding) setDecision(null); }}
        title={decision?.aksi === 'setujui' ? 'Setujui pengajuan?' : 'Tolak pengajuan?'}
        subtitle={decision ? `${REQUEST_TYPE_LABEL[decision.request.jenis]} · ${decision.request.pemohon.nama}` : undefined}
        size="md"
        footer={
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setDecision(null)} disabled={deciding}>Batal</Button>
            <Button
              variant={decision?.aksi === 'setujui' ? 'primary' : 'danger'}
              icon={decision?.aksi === 'setujui' ? 'checkCircle' : 'xCircle'}
              loading={deciding}
              onClick={() => void submitDecision()}
            >
              {decision?.aksi === 'setujui' ? 'Ya, setujui' : 'Ya, tolak pengajuan'}
            </Button>
          </div>
        }
      >
        {decision ? (
          <div className="form-stack">
            {decisionError ? <Alert tone="error">{decisionError}</Alert> : null}
            <Alert tone={decision.aksi === 'setujui' ? 'info' : 'warning'}>
              {decision.aksi === 'setujui'
                ? decision.request.jenis === 'tukar'
      ? 'Jika ini persetujuan akhir Kepala klinik/Admin, jadwal kedua karyawan langsung ditukar. Pastikan keduanya sudah sepakat.'
                  : 'Jika ini persetujuan akhir, jadwal dan catatan absensi terkait akan diperbarui otomatis.'
                : 'Pengajuan akan ditutup dengan status ditolak. Tuliskan alasan yang jelas untuk pemohon.'}
            </Alert>
            <Field
              label={decision.aksi === 'tolak' ? 'Alasan penolakan' : 'Catatan (opsional)'}
              htmlFor="decision-note"
              hint={decision.aksi === 'tolak' ? 'Wajib diisi, minimal 3 karakter.' : 'Tambahkan pesan untuk pemohon bila perlu.'}
            >
              <textarea
                id="decision-note"
                className="input textarea"
                rows={4}
                maxLength={500}
                value={catatan}
                onChange={(event) => setCatatan(event.target.value)}
                placeholder={decision.aksi === 'tolak' ? 'Contoh: jadwal shift sudah penuh.' : 'Contoh: disetujui, semoga lekas pulih.'}
                disabled={deciding}
                autoFocus
              />
            </Field>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => { if (!cancelling) setCancelTarget(null); }}
        title="Batalkan pengajuan?"
        subtitle={cancelTarget ? `${REQUEST_TYPE_LABEL[cancelTarget.jenis]} · ${formatDateLong(cancelTarget.data.tanggal || cancelTarget.data.tanggalMulai || '')}` : undefined}
        size="sm"
        footer={
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setCancelTarget(null)} disabled={cancelling}>Kembali</Button>
            <Button variant="danger" icon="xCircle" loading={cancelling} onClick={() => void submitCancel()}>Ya, batalkan</Button>
          </div>
        }
      >
        <div className="form-stack">
          {cancelError ? <Alert tone="error">{cancelError}</Alert> : null}
          <p>Pengajuan yang dibatalkan tidak dapat dilanjutkan. Anda dapat membuat pengajuan baru bila diperlukan.</p>
        </div>
      </Modal>

      <FilePreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
