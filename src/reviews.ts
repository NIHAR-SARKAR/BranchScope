/** The part of `vscode.Memento` used here. */
interface Storage {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void>;
}

export interface Review {
  root: string;
  /** Commit hash, or `from..to`. */
  key: string;
  remaining: string[];
  total: number;
  lastActive: number;
}

const STORAGE_KEY = 'reviews';
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

/** Remembers which files of a commit or comparison still have to be reviewed. */
export class Reviews {
  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now
  ) {}

  /** Reviews in progress. Those untouched for 90 days are forgotten. */
  list(): Review[] {
    const all = this.storage.get<Review[]>(STORAGE_KEY) ?? [];
    return all.filter((r) => this.now() - r.lastActive < MAX_AGE_MS);
  }

  /** Files left to review, or null when there is no such review. */
  remaining(root: string, key: string): string[] | null {
    return this.find(root, key)?.remaining ?? null;
  }

  async start(root: string, key: string, files: string[]): Promise<void> {
    await this.save(root, key, { root, key, remaining: files, total: files.length, lastActive: this.now() });
  }

  async setReviewed(root: string, key: string, path: string, reviewed: boolean): Promise<void> {
    const review = this.find(root, key);
    if (!review) return;
    const others = review.remaining.filter((p) => p !== path);
    await this.save(root, key, { ...review, remaining: reviewed ? others : [...others, path], lastActive: this.now() });
  }

  async end(root: string, key: string): Promise<void> {
    await this.save(root, key, undefined);
  }

  async endAll(): Promise<void> {
    await this.storage.update(STORAGE_KEY, undefined);
  }

  private find(root: string, key: string): Review | undefined {
    return this.list().find((r) => r.root === root && r.key === key);
  }

  private async save(root: string, key: string, review: Review | undefined): Promise<void> {
    const others = this.list().filter((r) => r.root !== root || r.key !== key);
    await this.storage.update(STORAGE_KEY, review ? [...others, review] : others);
  }
}
