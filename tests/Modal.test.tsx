import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Modal } from '../src/components/ui';

afterEach(() => cleanup());

function Harness() {
  const [value, setValue] = useState('');
  return (
    <Modal open onClose={() => undefined} title="Tambah karyawan">
      <label htmlFor="nama-uji">Nama lengkap</label>
      <input id="nama-uji" value={value} onChange={(event) => setValue(event.target.value)} />
    </Modal>
  );
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, ms));
  });
}

describe('Modal — fokus tetap di input saat pengguna mengetik', () => {
  it('tidak memindahkan fokus ke tombol tutup setiap kali nilai form berubah', async () => {
    render(<Harness />);
    // Fokus awal tombol tutup dari efek pembukaan modal memang disengaja.
    await wait(45);
    const input = screen.getByLabelText('Nama lengkap');
    input.focus();
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: 'S' } });
    await wait(55);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('S');

    fireEvent.change(input, { target: { value: 'Se' } });
    await wait(55);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Se');
    expect(screen.getByRole('button', { name: 'Tutup dialog' })).not.toHaveFocus();
  });
});
