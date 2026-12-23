import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../../generated/prisma/client.js';
import { ENV, type Env } from '../config/env.js';

export type Tx = Prisma.TransactionClient;
/** Accepted by services that may run inside a caller's transaction. */
export type Db = PrismaService | Tx;

// Raw queries pass instants as parameters; a non-UTC session zone would shift them.
const adapterFor = (connectionString: string) =>
  new PrismaPg({ connectionString, options: '-c timezone=UTC' });

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: adapterFor(env.DATABASE_URL) });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
