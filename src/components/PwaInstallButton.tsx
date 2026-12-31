import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Alert, Button, Modal } from './ui';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function InstallPwaButton({
  block = false,
  variant = 'ghost',
  label = 'Install aplikasi',
  onDone,
}: {
  block?: boolean;
  variant?: 'ghost' | 'outline';
  label?: string;
  onDone?: () => void;
}) {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [helpOpen, setHelpOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
      onDone?.();
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [onDone]);

  if (installed) return null;

  const install = async () => {
    if (!prompt) {
      setHelpOpen(true);
      return;
    }
    setInstalling(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') setPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <>
      <Button variant={variant} size="sm" block={block} icon="download" loading={installing} onClick={() => void install()}>
        {label}
      </Button>
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Install Absen Studio"
        subtitle="Buka sebagai aplikasi layar penuh"
        size="sm"
      >
        <div className="form-stack">
          <Alert tone="info">
            Setelah dipasang, Absen Studio muncul di layar utama dan dibuka tanpa address bar browser.
          </Alert>
          <div className="install-help-list">
            <div><strong><Icon name="user" size={17} /> Android — Chrome/Edge</strong><span>Ketuk menu ⋮ di browser, lalu <b>Install app</b> atau <b>Tambahkan ke layar utama</b>.</span></div>
            <div><strong><Icon name="user" size={17} /> iPhone/iPad — Safari</strong><span>Ketuk tombol Bagikan, lalu <b>Tambah ke Layar Utama</b>.</span></div>
            <div><strong><Icon name="download" size={17} /> Desktop — Chrome/Edge</strong><span>Klik ikon Install di address bar, atau menu ⋮ → <b>Install Absen Studio</b>.</span></div>
          </div>
          <Button icon="checkCircle" onClick={() => setHelpOpen(false)}>Mengerti</Button>
        </div>
      </Modal>
    </>
  );
}
