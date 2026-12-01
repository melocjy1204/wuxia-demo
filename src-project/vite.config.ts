import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import fs from 'node:fs';
import path from 'node:path';

/** 清单与图标来自 public/，发布时和 HTML 放在一起；不要用带 hash 的文件名。 */
function stablePwaLinks(): Plugin {
  const rewrite = (html: string) =>
    html
      .replace(/href="\.\/manifest-[^"]+\.webmanifest"/, 'href="./manifest.webmanifest"')
      .replace(/href="\.\/apple-touch-icon-[^"]+\.png"/, 'href="./icons/apple-touch-icon.png"')
      .replace(/href="\.\/icon-32-[^"]+\.png"/, 'href="./icons/icon-32.png"');
  return {
    name: 'stable-pwa-links',
    enforce: 'post',
    transformIndexHtml: { order: 'post', handler: rewrite },
    closeBundle() {
      const dir = path.resolve('dist');
      const htmlPath = path.join(dir, 'index.html');
      if (!fs.existsSync(htmlPath)) return;
      fs.writeFileSync(htmlPath, rewrite(fs.readFileSync(htmlPath, 'utf8')));
      for (const f of fs.readdirSync(dir)) {
        if (/^(manifest-|apple-touch-icon-|icon-32-)/.test(f)) fs.unlinkSync(path.join(dir, f));
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), viteSingleFile(), stablePwaLinks()],
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 100000000, cssCodeSplit: false }
});
