// Installs a packaged extension into a fresh VS Code and starts it.
// Usage: node scripts/smoke/run.js <file.vsix> [minimum | stable | <version>]
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath, runTests } = require('@vscode/test-electron');

async function main() {
  const [file, wanted = 'stable'] = process.argv.slice(2);
  const { engines } = require('../../package.json');
  const version = wanted === 'minimum' ? engines.vscode.replace('^', '') : wanted;
  const vscodeExecutablePath = await downloadAndUnzipVSCode(version);

  // Short, because macOS limits the length of socket paths in the user data folder.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-'));
  try {
    const repo = path.join(temp, 'repo');
    fs.mkdirSync(repo);
    const git = (...args) => execFileSync('git', args, { cwd: repo });
    git('init', '-q');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'First');

    const folders = [`--user-data-dir=${path.join(temp, 'data')}`, `--extensions-dir=${path.join(temp, 'ext')}`];
    const isWindows = process.platform === 'win32';
    // The command line tool is a .cmd file on Windows, which needs a shell and thus quotes.
    const quote = (text) => (isWindows ? `"${text}"` : text);
    const cli = resolveCliPathFromVSCodeExecutablePath(vscodeExecutablePath);
    const install = spawnSync(quote(cli), [...folders, '--install-extension', path.resolve(file)].map(quote), {
      shell: isWindows,
      stdio: 'inherit',
    });
    if (install.status !== 0) throw new Error('The package could not be installed.');

    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath: __dirname,
      extensionTestsPath: path.join(__dirname, 'index.js'),
      launchArgs: [repo, ...folders, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes'],
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
