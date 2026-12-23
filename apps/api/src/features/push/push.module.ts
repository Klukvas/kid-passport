import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../core/config/env.js';
import { ExpoPush } from '../../core/providers/expo-push.js';
import { FakePush, PUSH, type PushProvider } from '../../core/providers/push.js';
import { disabled } from '../../core/providers/select.js';
import { PushReceipts } from './push-receipts.js';

function push(env: Env): PushProvider {
  if (env.pushProvider === 'fake') return new FakePush();
  if (env.pushProvider === 'disabled') return disabled<PushProvider>(['send', 'receipts']);
  return new ExpoPush({ accessToken: env.EXPO_ACCESS_TOKEN });
}

@Module({
  providers: [{ provide: PUSH, useFactory: push, inject: [ENV] }, PushReceipts],
  exports: [PUSH],
})
export class PushModule {}
