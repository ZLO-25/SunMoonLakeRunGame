import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** `npm run build:text`: binary files become base64 JSON, for hosts that refuse unknown file types. */
const textAssets = {
  name: 'text-assets',
  closeBundle() {
    for (const dir of ['dist-text/data', 'dist-text/assets']) for (const f of readdirSync(dir)) {
      if (!/\.(bin|glb)$/.test(f)) continue;
      writeFileSync(`${dir}/${f}.json`, JSON.stringify(readFileSync(`${dir}/${f}`).toString('base64')));
      rmSync(`${dir}/${f}`);
    }
  },
};
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'text' ? [textAssets] : [],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsDir: 'js', outDir: mode === 'text' ? 'dist-text' : 'dist' },
}));
