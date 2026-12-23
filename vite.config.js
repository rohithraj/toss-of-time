import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PROD_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none';";

function securityHeadersPlugin() {
  return {
    name: 'prod-csp',
    transformIndexHtml(html, ctx) {
      if (!ctx?.bundle) return html;
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />`
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [securityHeadersPlugin()],
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        bet: resolve(__dirname, 'bet/index.html'),
        mint: resolve(__dirname, 'mint/index.html'),
      },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
});
