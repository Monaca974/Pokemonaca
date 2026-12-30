import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Liste de tous les fichiers de l'app (code découpé, worker, OCR) : le service worker les garde dès l'installation,
// pour que le scanner s'ouvre aussi hors ligne, même s'il n'a jamais été ouvert depuis la dernière mise à jour.
function precacheList() {
  return {
    name: 'pm-precache',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => /\.(js|css|wasm|woff2?)$/.test(f)).map((f) => `/${f}`);
      const walk = (dir, base) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p, `${base}${n}/`) : [`${base}${n}`]; });
      let ocr = [];
      try { ocr = walk('public/scan/ocr', '/scan/ocr/'); } catch { /* rien */ }
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify({ v: Date.now(), files: [...files, ...ocr] }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheList()],
  server: { proxy: { '/api': 'http://localhost:8888' } },
});
