/** Enough for any real rush; a flood beyond it must not pile up in memory. */
const MAX_WAITING = 2000;

/** Lets at most `size` callers in at a time; the others wait in line, but not for ever. */
export class Gate {
  private free: number;
  private readonly waiting: (() => void)[] = [];

  constructor(size: number) {
    this.free = size;
  }

  /** Resolves with the function that gives the place back; rejects after `waitMs` in line. */
  async enter(waitMs: number): Promise<() => void> {
    if (this.free > 0) this.free -= 1;
    else if (this.waiting.length >= MAX_WAITING) throw new Error('busy');
    else await this.turn(waitMs);
    return () => {
      const next = this.waiting.shift();
      if (next) next();
      else this.free += 1;
    };
  }

  private turn(waitMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const start = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(start), 1);
        reject(new Error('busy'));
      }, waitMs);
      this.waiting.push(start);
    });
  }
}
