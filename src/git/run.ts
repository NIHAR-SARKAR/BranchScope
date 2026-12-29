import { spawn } from 'child_process';

const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    /** Everything git printed; conflicts are reported on stdout. */
    readonly output = stderr
  ) {
    super(message);
  }
}

let gitPath = 'git';

/** Uses another Git executable, e.g. a portable installation. */
export function setGitPath(path: string): void {
  gitPath = path;
}

export interface RunOptions {
  cwd?: string;
  input?: string;
  signal?: AbortSignal;
  env?: Record<string, string>;
}

export async function runGit(args: string[], options?: RunOptions): Promise<string> {
  return (await runGitRaw(args, options)).toString('utf8');
}

/** Returns the output as it is, for files that are not text. */
export function runGitRaw(args: string[], options: RunOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(gitPath, args, {
      cwd: options.cwd,
      env: {
        ...process.env,
        LC_ALL: 'C',
        // There is no terminal: never wait for an editor or a password prompt.
        GIT_EDITOR: 'true',
        GIT_TERMINAL_PROMPT: '0',
        // Reading the repository must not rewrite the index and retrigger the watcher.
        GIT_OPTIONAL_LOCKS: '0',
        ...options.env,
      },
      shell: false,
      windowsHide: true,
      signal: options.signal,
    });

    // Decode only once complete: a chunk can end in the middle of a UTF-8 character.
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let size = 0;

    child.stdout.on('data', (data: Buffer) => {
      size += data.length;
      if (size > MAX_OUTPUT_BYTES) {
        child.kill();
        reject(new GitError(`git ${args[0]} produced too much output.`, ''));
        return;
      }
      stdout.push(data);
    });
    child.stderr.on('data', (data: Buffer) => stderr.push(data));

    child.on('error', (err) => {
      reject(new GitError(err.name === 'AbortError' ? 'Cancelled.' : `Could not run git: ${err.message}`, ''));
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(stdout));
        return;
      }
      const out = Buffer.concat(stdout).toString('utf8');
      const err = Buffer.concat(stderr).toString('utf8').trim();
      reject(new GitError(err || out.trim() || `git ${args[0]} exited with code ${code}.`, err, `${out}\n${err}`));
    });

    // git may exit without reading its input.
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}

/** Rejects names git would read as an option. */
export function safeName(name: string): string {
  if (!name || name.startsWith('-')) throw new GitError(`Invalid name: "${name}"`, '');
  return name;
}

const versions = new Map<string, Promise<[number, number]>>();

/** For options that older versions of Git do not know. */
export async function isGitAtLeast(major: number, minor: number): Promise<boolean> {
  let version = versions.get(gitPath);
  if (!version) {
    version = runGit(['--version']).then((out) => {
      const match = out.match(/(\d+)\.(\d+)/);
      return match ? [Number(match[1]), Number(match[2])] : [0, 0];
    });
    versions.set(gitPath, version);
  }
  const [actualMajor, actualMinor] = await version;
  return actualMajor > major || (actualMajor === major && actualMinor >= minor);
}
