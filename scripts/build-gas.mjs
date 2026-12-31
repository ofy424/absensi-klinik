import { build } from 'vite';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'apps-script/dist');
mkdirSync(outDir, { recursive: true });
rmSync(resolve(outDir, 'Code.gs'), { force: true });

await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: 'info',
  build: {
    outDir,
    emptyOutDir: false,
    target: 'es2020',
    minify: false,
    lib: {
      entry: resolve(root, 'apps-script/src/main.ts'),
      formats: ['iife'],
      name: 'AbsenMommyStudioApi',
      fileName: () => 'Code.gs',
    },
    rollupOptions: {
      output: {
        extend: true,
      },
    },
  },
});

if (!existsSync(resolve(outDir, 'Code.gs'))) {
  const fallback = resolve(outDir, 'Code.gs.js');
  if (existsSync(fallback)) renameSync(fallback, resolve(outDir, 'Code.gs'));
}

copyFileSync(
  resolve(root, 'apps-script/appsscript.json'),
  resolve(outDir, 'appsscript.json'),
);
if (!existsSync(resolve(outDir, 'Code.gs'))) {
  throw new Error('Bundel Apps Script tidak ditemukan setelah proses build.');
}

// Apps Script hanya menampilkan fungsi di toolbar Run jika berupa deklarasi function
// tingkat atas. Bundel IIFE menyembunyikan fungsi di dalam closure, jadi tambahkan
// pembungkus global yang memanggil namespace internal.
appendFileSync(
  resolve(outDir, 'Code.gs'),
  [
    '',
    '// --- Titik masuk global untuk toolbar Run editor Apps Script dan trigger ---',
    'function doGet(e) { return globalThis.__ABSEN_MOMMY_API__.doGet(e); }',
    'function doPost(e) { return globalThis.__ABSEN_MOMMY_API__.doPost(e); }',
    'function setup() { return globalThis.__ABSEN_MOMMY_API__.setup(); }',
    'function kirimPengingat() { return globalThis.__ABSEN_MOMMY_API__.kirimPengingat(); }',
    'function bersihkanFileLama() { return globalThis.__ABSEN_MOMMY_API__.bersihkanFileLama(); }',
    'function pastikanJadwalOtomatis() { return globalThis.__ABSEN_MOMMY_API__.pastikanJadwalOtomatis(); }',
    'function pulihkanAdmin() { return globalThis.__ABSEN_MOMMY_API__.pulihkanAdmin(); }',
    '',
  ].join('\n'),
);
console.log('Apps Script berhasil dibangun ke apps-script/dist/Code.gs');
