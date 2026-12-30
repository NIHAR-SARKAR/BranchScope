const esbuild = require('esbuild');
const path = require('path');

const args = process.argv.slice(2);
const isProduction = args.includes('--production');
const isWatch = args.includes('--watch');

const markerPlugin = {
  name: 'watch-marker',
  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started');
    });
    build.onEnd((result) => {
      if (result.errors.length > 0) {
        console.error('[watch] build failed');
      } else {
        console.log('[watch] build finished, watching for changes...');
      }
    });
  },
};

const baseConfig = {
  bundle: true,
  minify: isProduction,
  sourcemap: !isProduction,
  target: ['es2022'],
  logLevel: 'info',
  plugins: isWatch ? [markerPlugin] : [],
};

const extensionConfig = {
  ...baseConfig,
  entryPoints: [path.join(__dirname, 'src', 'extension.ts')],
  outfile: path.join(__dirname, 'out', 'extension.js'),
  platform: 'node',
  external: ['vscode'],
  format: 'cjs',
};

const webviewConfig = {
  ...baseConfig,
  entryPoints: [path.join(__dirname, 'src', 'webview', 'index.tsx')],
  outfile: path.join(__dirname, 'out', 'webview.js'),
  platform: 'browser',
  format: 'iife',
  loader: {
    '.module.css': 'local-css',
  },
};

const sidebarConfig = {
  ...webviewConfig,
  entryPoints: [path.join(__dirname, 'src', 'webview', 'sidebar', 'index.tsx')],
  outfile: path.join(__dirname, 'out', 'sidebar.js'),
};

async function main() {
  if (isWatch) {
    const ctx1 = await esbuild.context(extensionConfig);
    const ctx2 = await esbuild.context(webviewConfig);
    const ctx3 = await esbuild.context(sidebarConfig);
    await Promise.all([ctx1.watch(), ctx2.watch(), ctx3.watch()]);
  } else {
    await Promise.all([esbuild.build(extensionConfig), esbuild.build(webviewConfig), esbuild.build(sidebarConfig)]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
