import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { PrismaService, type Db } from '../prisma/prisma.service.js';
import { derive, fieldAad, open, seal, type Bytes, type FieldRef } from './field-crypto.js';
import { decryptChunks, encryptChunks } from './file-stream.js';

export const DEK_TTL_MS = 5 * 60_000;
const SWEEP_MS = 60_000;

const wrapAad = (familyId: string, masterKeyId: string) =>
  `kp|dek|v1|${familyId.toLowerCase()}|${masterKeyId}`;

/** Encryption bound to one family. The only way to read or write `...Enc` columns and files. */
export class FamilyCipher {
  private readonly fieldKey: Buffer;

  constructor(
    readonly familyId: string,
    private readonly dek: Buffer,
  ) {
    this.fieldKey = derive(dek, 'kp|field|v1');
  }

  encrypt(ref: FieldRef, value: string): Bytes {
    return seal(this.fieldKey, fieldAad(this.familyId, ref), Buffer.from(value, 'utf8'));
  }

  encryptOptional(ref: FieldRef, value: string | null | undefined): Bytes | null {
    return value === null || value === undefined ? null : this.encrypt(ref, value);
  }

  decrypt(ref: FieldRef, data: Uint8Array): string {
    return open(this.fieldKey, fieldAad(this.familyId, ref), data).toString('utf8');
  }

  decryptOptional(ref: FieldRef, data: Uint8Array | null | undefined): string | null {
    return data ? this.decrypt(ref, data) : null;
  }

  encryptFile(fileId: string, salt: Uint8Array, source: AsyncIterable<Uint8Array>): Readable {
    return Readable.from(encryptChunks(source, this.fileKey(fileId, salt)), { objectMode: false });
  }

  decryptFile(fileId: string, salt: Uint8Array, source: AsyncIterable<Uint8Array>): Readable {
    return Readable.from(decryptChunks(source, this.fileKey(fileId, salt)), { objectMode: false });
  }

  private fileKey(fileId: string, salt: Uint8Array): Buffer {
    const info = `kp|file|v1|${this.familyId.toLowerCase()}|${fileId.toLowerCase()}`;
    return derive(this.dek, info, salt);
  }
}

@Injectable()
export class FamilyCryptoService implements OnModuleInit, OnModuleDestroy {
  private readonly cache = new Map<string, { dek: Buffer; expiresAt: number }>();
  /** Bumped by every eviction: a read that started before it must not fill the cache. */
  private readonly generations = new Map<string, number>();
  private sweeper?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.checkMasterKeys();
    this.sweeper = setInterval(() => this.sweep(), SWEEP_MS);
    this.sweeper.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweeper);
    this.cache.clear();
  }

  get cachedKeys(): number {
    return this.cache.size;
  }

  sweep(now = Date.now()): void {
    for (const [id, { expiresAt }] of this.cache) if (expiresAt <= now) this.cache.delete(id);
  }

  /** Every master key in use must be configured and must unwrap one of its data keys. */
  async checkMasterKeys(): Promise<void> {
    const samples = await this.prisma.familyKey.findMany({ distinct: ['masterKeyId'] });
    for (const row of samples) {
      if (!this.env.masterKeys.byId.has(row.masterKeyId)) {
        throw new Error(
          `master key "${row.masterKeyId}" is used by family keys but not configured`,
        );
      }
      try {
        this.unwrap(row.familyId, row.masterKeyId, row.wrappedDek);
      } catch {
        throw new Error(`master key "${row.masterKeyId}" does not unwrap existing family keys`);
      }
    }
  }

  async createKey(familyId: string, db: Db = this.prisma): Promise<FamilyCipher> {
    const dek = randomBytes(32);
    const masterKeyId = this.env.masterKeys.active;
    await db.familyKey.create({
      data: { familyId, masterKeyId, wrappedDek: this.wrap(familyId, masterKeyId, dek) },
    });
    this.evict(familyId);
    return new FamilyCipher(familyId, dek);
  }

  /** `committed`: what `db` shows is committed, so the key may be cached. */
  async forFamily(
    familyId: string,
    db: Db = this.prisma,
    committed = db === this.prisma,
  ): Promise<FamilyCipher> {
    const id = familyId.toLowerCase();
    const cached = this.cache.get(id);
    if (cached && cached.expiresAt > Date.now()) return new FamilyCipher(id, cached.dek);
    const generation = this.generations.get(id);
    const row = await db.familyKey.findUniqueOrThrow({ where: { familyId: id } });
    const dek = this.unwrap(id, row.masterKeyId, row.wrappedDek);
    // The lifetime is not extended on use: a deleted family's key leaves memory within the TTL.
    // A transaction may show a key that is rolled back later.
    if (committed && this.generations.get(id) === generation) {
      this.cache.set(id, { dek, expiresAt: Date.now() + DEK_TTL_MS });
    }
    return new FamilyCipher(id, dek);
  }

  /** Crypto-shredding: after this commit the family's ciphertext is unreadable. */
  async destroyKey(familyId: string): Promise<void> {
    await this.prisma.familyKey.deleteMany({ where: { familyId } });
    this.evict(familyId);
  }

  evict(familyId: string): void {
    const id = familyId.toLowerCase();
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1);
    this.cache.delete(id);
  }

  /** Re-wraps data keys with the active master key. Data itself is not touched. */
  async rewrap(batchSize = 500): Promise<number> {
    const active = this.env.masterKeys.active;
    let total = 0;
    for (;;) {
      const rows = await this.prisma.familyKey.findMany({
        where: { masterKeyId: { not: active } },
        take: batchSize,
      });
      if (rows.length === 0) return total;
      for (const row of rows) {
        const dek = this.unwrap(row.familyId, row.masterKeyId, row.wrappedDek);
        const { count } = await this.prisma.familyKey.updateMany({
          where: { familyId: row.familyId, masterKeyId: row.masterKeyId },
          data: {
            masterKeyId: active,
            wrappedDek: this.wrap(row.familyId, active, dek),
            rewrappedAt: new Date(),
          },
        });
        total += count;
      }
    }
  }

  private masterKey(id: string): Buffer {
    const key = this.env.masterKeys.byId.get(id);
    if (!key) throw new Error(`unknown master key "${id}"`);
    return key;
  }

  private wrap(familyId: string, masterKeyId: string, dek: Buffer): Bytes {
    return seal(this.masterKey(masterKeyId), wrapAad(familyId, masterKeyId), dek);
  }

  private unwrap(familyId: string, masterKeyId: string, wrapped: Uint8Array): Buffer {
    return open(this.masterKey(masterKeyId), wrapAad(familyId, masterKeyId), wrapped);
  }
}
