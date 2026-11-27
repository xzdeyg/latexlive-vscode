import { build } from 'esbuild';
import { copyFile, cp, mkdir } from 'node:fs/promises';

const webview = 'dist/webview';
const katex = 'node_modules/katex';

await Promise.all([
  build({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    outfile: 'dist/extension.js',
  }),
  build({
    entryPoints: ['webview/main.ts'],
    bundle: true,
    platform: 'browser',
    outfile: webview + '/main.js',
  }),
  mkdir(webview, { recursive: true }).then(() => Promise.all([
    copyFile('webview/styles.css', webview + '/styles.css'),
    copyFile(katex + '/dist/katex.min.css', webview + '/katex.min.css'),
    cp(katex + '/dist/fonts', webview + '/fonts', { recursive: true }),
    copyFile(katex + '/LICENSE', 'dist/KaTeX-LICENSE'),
  ])),
]);
