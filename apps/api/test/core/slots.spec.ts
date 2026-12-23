import { describe, expect, it } from 'vitest';
import { Slots } from '../../src/core/concurrency/slots.js';

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('slots', () => {
  it('hold to both limits, and one waiting key does not hold up another', async () => {
    const slots = new Slots({ perKey: 1, total: 2, waitMs: 5000 });
    const running: string[] = [];
    const order: string[] = [];
    let most = 0;
    const work = (key: string) =>
      slots.run(key, async () => {
        expect(running).not.toContain(key);
        running.push(key);
        order.push(key);
        most = Math.max(most, running.length);
        await later(20);
        running.splice(running.indexOf(key), 1);
      });
    await Promise.all(['a', 'a', 'a', 'b', 'c'].map(work));
    expect(most).toBe(2);
    expect(order).toEqual(['a', 'b', 'a', 'c', 'a']);
  });

  it('answer that they are busy after the wait, and free the place after a failure', async () => {
    const slots = new Slots({ perKey: 1, total: 1, waitMs: 30 });
    const slow = slots.run('a', () => later(120));
    await expect(slots.run('b', () => later(0))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await slow;
    await expect(slots.run('a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await slots.run('a', () => Promise.resolve(1))).toBe(1);
  });
});
