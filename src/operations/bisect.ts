import * as vscode from 'vscode';
import { formatCommand } from '../git/commands';
import { operationNames, type BisectVerdict } from '../shared/messages';
import { short, type Runner } from './runner';

/** Finds the commit that introduced a problem by testing a few in between. */
export class BisectOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  async start(good: string, bad: string): Promise<void> {
    const [status, commits] = await Promise.all([this.git.getStatus(), this.git.getSubjects([good, bad])]);
    const blocked = status.bisect ? 'bisect' : status.operation && operationNames[status.operation];
    if (blocked) {
      void vscode.window.showWarningMessage(`BranchScope: Finish or abort the ${blocked} first.`);
      return;
    }
    const nameOf = (i: number) => `${short(commits[i].hash)} ${commits[i].subject}`;
    const pairOf = (order: unknown) => (order === 'fixed' ? [bad, good] : [good, bad]);
    const values = await this.runner.host.ask({
      title: 'Find the Commit That Broke Something',
      action: 'Start',
      fields: [
        {
          kind: 'radio',
          name: 'order',
          label: 'Git checks out commits between these two, and you say whether each one works',
          value: 'broken',
          options: [
            { value: 'broken', label: 'The older one works, the newer one does not', hint: `Works: ${nameOf(0)}` },
            { value: 'fixed', label: 'The other way round', hint: `Works: ${nameOf(1)}` },
          ],
        },
      ],
      check: ({ order }) => {
        const [works, broken] = pairOf(order);
        return {
          command: formatCommand(['bisect', 'start', short(broken), short(works)]),
          // Only a hint: git refuses by itself when a file would be overwritten.
          warning: status.changes > 0 ? 'You have uncommitted changes. They stay in your files and can influence your tests.' : undefined,
        };
      },
    });
    if (!values) return;
    const [works, broken] = pairOf(values.order);
    if (await this.runner.run('Starting bisect', () => this.git.startBisect(works, broken))) await this.showResult();
  }

  async mark(verdict: BisectVerdict, hash?: string): Promise<void> {
    if (await this.runner.run(`Marking as ${verdict === 'skip' ? 'skipped' : verdict}`, () => this.git.markBisect(verdict, hash))) await this.showResult();
  }

  async stop(): Promise<void> {
    await this.runner.run('Ending bisect', () => this.git.stopBisect());
  }

  private async showResult(): Promise<void> {
    const { bisect } = await this.git.getStatus();
    if (bisect?.suspects?.length === 1) this.runner.host.open(bisect.suspects[0].hash);
  }
}
