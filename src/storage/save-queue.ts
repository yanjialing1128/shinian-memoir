import type { LibraryState } from './memory-store';

/** Each snapshot is the entire library, so only the latest pending one is needed. */
export class SaveQueue {
  private pending: LibraryState | null = null;
  private running: Promise<void> | null = null;
  error: Error | null = null;

  constructor(
    private readonly write: (state: LibraryState) => Promise<void>,
    private readonly onChange: () => void,
  ) {}

  get busy(): boolean {
    return this.running !== null;
  }

  push(state: LibraryState): void {
    this.pending = state;
    this.error = null;
    if (!this.running) {
      this.running = Promise.resolve().then(() => this.drain());
      this.onChange();
    }
  }

  async flush(): Promise<boolean> {
    while (this.running) await this.running;
    return this.error === null;
  }

  private async drain(): Promise<void> {
    while (this.pending) {
      const state = this.pending;
      this.pending = null;
      try {
        await this.write(state);
        this.error = null;
      } catch (cause) {
        this.error = cause instanceof Error ? cause : new Error('写入失败，请检查磁盘空间。');
      }
    }
    this.running = null;
    this.onChange();
  }
}
