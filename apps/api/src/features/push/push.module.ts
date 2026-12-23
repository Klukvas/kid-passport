import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { FakePush, PUSH, type PushProvider } from '../../core/providers/push.js';
import { disabled, notImplemented } from '../../core/providers/select.js';

function push(env: Env): PushProvider {
  if (env.pushProvider === 'fake') return new FakePush();
  if (env.pushProvider === 'disabled') return disabled<PushProvider>(['send', 'receipts']);
  return notImplemented('PUSH_PROVIDER=expo');
}

@Module({ providers: [{ provide: PUSH, useFactory: push, inject: [ENV] }], exports: [PUSH] })
export class PushModule {}
