import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GitClient } from '../git/gitClient';
import type { LogQuery } from '../shared/messages';

export const ALL: LogQuery = { hiddenRefs: [], showRemotes: true };

/** A throwaway repository, independent of the developer's Git configuration. */
export class TestRepo {
  readonly dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'branchscope-')));
  readonly client = new GitClient(this.dir);

  constructor(bare = false) {
    this.git('init', '-q', ...(bare ? ['--bare'] : []));
    // Written directly because starting a git process per setting is slow on Windows.
    const gitDir = path.join(this.dir, bare ? '' : '.git');
    fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n');
    fs.appendFileSync(
      path.join(gitDir, 'config'),
      [
        '[user]\nname = Test User\nemail = test@example.com',
        '[commit]\ngpgsign = false',
        '[tag]\ngpgsign = false',
        '[core]\nautocrlf = false\n',
      ].join('\n')
    );
  }

  git(...args: string[]): string {
    return execFileSync('git', args, { cwd: this.dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  }

  write(file: string, content: string): void {
    fs.writeFileSync(path.join(this.dir, file), content);
  }

  read(file: string): string {
    return fs.readFileSync(path.join(this.dir, file), 'utf8');
  }

  /** Writes a file, commits it and returns the commit hash. */
  commit(file: string, content: string, ...message: string[]): string {
    this.write(file, content);
    this.git('add', '-A');
    this.git('commit', '-q', ...message.flatMap((m) => ['-m', m]));
    return this.readHead();
  }

  /** Reads the current commit without starting a process. */
  private readHead(): string {
    const head = this.read('.git/HEAD').trim();
    return head.startsWith('ref: ') ? this.read(`.git/${head.slice(5)}`).trim() : head;
  }

  async messages(query: LogQuery = ALL): Promise<string[]> {
    return (await this.client.getLog(query, 0, 100)).commits.map((c) => c.message);
  }

  dispose(): void {
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
