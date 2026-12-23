import { Controller, Get, Req } from '@nestjs/common';
import { type Request } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Public } from '../../src/core/authz/declarations.js';
import { startApp } from '../helpers/app.js';

@Controller('client-ip')
class ClientIp {
  @Public('test')
  @Get()
  get(@Req() req: Request) {
    return { ip: req.ip!.replace(/^::ffff:/, '') };
  }
}

async function addressesSeen(trusted: string, forwarded: string[]): Promise<string[]> {
  const t = await startApp({
    controllers: [ClientIp],
    variables: { TRUSTED_PROXIES: trusted },
  });
  const seen: string[] = [];
  for (const header of forwarded) {
    const response = await request(t.server).get('/v1/client-ip').set('X-Forwarded-For', header);
    seen.push((response.body as { ip: string }).ip);
  }
  await t.close();
  return seen;
}

// The test client connects from the loopback address, which plays the nearest proxy.
describe('client address behind proxies', () => {
  it('ignores the header of an untrusted peer', async () => {
    expect(await addressesSeen('none', ['6.6.6.6'])).toEqual(['127.0.0.1']);
    expect(await addressesSeen('10.0.0.0/8', ['6.6.6.6'])).toEqual(['127.0.0.1']);
  });

  it('takes what one trusted proxy saw, not what the client prepended', async () => {
    expect(await addressesSeen('127.0.0.1', ['6.6.6.6, 1.1.1.1'])).toEqual(['1.1.1.1']);
  });

  it('serves site traffic through two proxies and mobile traffic through one', async () => {
    expect(
      await addressesSeen('127.0.0.1, 10.0.0.0/8', [
        '6.6.6.6, 2.2.2.2, 10.0.0.5',
        '6.6.6.6, 3.3.3.3',
      ]),
    ).toEqual(['2.2.2.2', '3.3.3.3']);
  });
});
