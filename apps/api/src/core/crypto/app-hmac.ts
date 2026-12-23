import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';

export type HmacPurpose =
  'login-code' | 'login-email' | 'invite-code' | 'csrf' | 'rate-limit' | 'transfer-objection';

/** Keyed hashes under APP_HMAC_KEY; the purpose label keeps the uses apart. */
@Injectable()
export class AppHmac {
  constructor(@Inject(ENV) private readonly env: Env) {}

  mac(purpose: HmacPurpose, ...parts: string[]): Uint8Array<ArrayBuffer> {
    const mac = createHmac('sha256', this.env.appHmacKey).update([purpose, ...parts].join('|'));
    return new Uint8Array(mac.digest());
  }
}

export function safeEqual(a: Uint8Array | string, b: Uint8Array | string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
