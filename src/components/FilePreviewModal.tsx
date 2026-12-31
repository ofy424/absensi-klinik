import { useEffect, useState } from 'react';
import { fetchProtectedFile, errorText } from '../lib/api';
import { Icon } from './Icon';
import { Alert, Button, Modal, Spinner } from './ui';

export interface PreviewFile {
  id: string;
  nama: string;
  mime: string;
}

export function FilePreviewModal({
  file,
  onClose,
}: {
  file: PreviewFile | null;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [mime, setMime] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) {
      setUrl('');
      setMime('');
      setError('');
      setLoading(false);
      return;
    }
    let active = true;
    let objectUrl = '';
    setLoading(true);
    setError('');
    setUrl('');
    fetchProtectedFile(file.id)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        setMime(blob.type || file.mime);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Lampiran tidak dapat dibuka.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const isImage = mime.startsWith('image/');
  const isPdf = mime === 'application/pdf';

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={file?.nama || 'Lampiran'}
      subtitle="Dokumen hanya dapat diakses oleh pihak yang berwenang."
      size="lg"
      footer={
        <div className="modal-actions split">
          <Button variant="ghost" onClick={onClose}>Tutup</Button>
          {url && file ? (
            <a className="btn btn-primary btn-md" href={url} download={file.nama}>
              <Icon name="download" size={17} /><span>Unduh file</span>
            </a>
          ) : null}
        </div>
      }
    >
      {loading ? <Spinner label="Membuka lampiran…" /> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {url && isImage ? (
        <div className="file-preview image">
          <img src={url} alt={`Pratinjau ${file?.nama || 'lampiran'}`} />
        </div>
      ) : null}
      {url && isPdf ? (
        <div className="file-preview pdf">
          <iframe src={url} title={`Pratinjau ${file?.nama || 'surat'}`} />
        </div>
      ) : null}
      {url && !isImage && !isPdf ? (
        <Alert tone="info">Pratinjau tidak tersedia untuk jenis file ini. Gunakan tombol Unduh file.</Alert>
      ) : null}
    </Modal>
  );
}
