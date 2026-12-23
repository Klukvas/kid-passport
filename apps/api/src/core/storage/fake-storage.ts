import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { assertStorageKey, type Storage } from './storage.js';

/** In memory; tests read and tamper with the stored bytes through `objects`. */
export class FakeStorage implements Storage {
  readonly objects = new Map<string, Buffer>();

  async put(key: string, content: Readable): Promise<void> {
    assertStorageKey(key);
    this.objects.set(key, await buffer(content));
  }

  async get(key: string): Promise<Readable> {
    const object = this.objects.get(key);
    if (!object) throw new Error('no such object');
    return Readable.from([object], { objectMode: false });
  }

  async size(key: string): Promise<number | null> {
    return this.objects.get(key)?.length ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}
