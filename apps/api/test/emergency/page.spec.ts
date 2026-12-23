import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type AddressInfo } from 'node:net';
import { type PublicEmergencyCard } from '@kp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cardPage } from '../../src/features/emergency/page.js';
import { seedAllergy, seedContact, seedLink } from '../health/seed.js';
import { familyWorld, startApp, type TestApp } from '../health/world.js';

const card: PublicEmergencyCard = {
  firstName: 'Test',
  allergies: [],
  medications: [],
  bloodGroup: null,
  contacts: [{ name: 'Mum', relationKey: 'mother', phone: '+380000000000' }],
  expiresAt: '2027-01-01T00:00:00.000Z',
};
const render = (data = card) => cardPage('uk', 'nonce', data, 'Europe/Kyiv');

describe('emergency page markup', () => {
  it('keeps list items and headings together in print, not whole sections', () => {
    const print = /@media print\{(.*)\}\n/.exec(render())![1]!;
    expect(print).toContain('li{break-inside:avoid}');
    expect(print).toContain('h2{break-after:avoid}');
    expect(print).not.toMatch(/section\{[^}]*break-inside/);
  });

  it('lets the name grow with the text size and hyphenates long words', () => {
    const html = render();
    expect(html).toContain('h1{font-size:min(2.25rem,13vw)');
    expect(html).toContain('hyphens:auto');
    expect(html).toContain('<html lang="uk">');
  });

  it('links from the header to the contacts only when there are some', () => {
    const html = render();
    expect(html).toMatch(/<header>.*<a class="jump" href="#contacts">Кому телефонувати<\/a>/s);
    expect(html).toContain('<section id="contacts">');
    expect(html).toContain('a.jump{display:inline-block;min-height:44px');
    expect(render({ ...card, contacts: [] })).not.toContain('href="#contacts"');
  });

  it.each([
    ['uk', 'Алергії не вказані.'],
    ['pl', 'Nie podano alergii.'],
    ['en', 'No allergies recorded.'],
  ] as const)('ends the empty allergy text with a period in %s', (locale, text) => {
    expect(cardPage(locale, 'n', card, 'Europe/Kyiv')).toContain(`<p>${text}</p>`);
  });
});

/** Playwright belongs to the workspace root; without its browser this check cannot run. */
const executablePath = '/opt/pw-browsers/chromium';
interface Page {
  on(event: 'console' | 'pageerror', listener: (message: { text?(): string }) => void): void;
  goto(url: string): Promise<{ headers(): Record<string, string> } | null>;
  click(selector: string): Promise<void>;
  evaluate<T>(run: string): Promise<T>;
}
interface Browser {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
const { chromium } = createRequire(import.meta.url)('@playwright/test') as {
  chromium: { launch(options: object): Promise<Browser> };
};

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

describe('in a browser', () => {
  it('applies its style under the real headers without a CSP error', async (context) => {
    const installed = existsSync(executablePath);
    if (!installed && !process.env.CI) context.skip();
    const w = await familyWorld(t);
    await seedAllergy(t, w, w.owner.userId);
    await seedContact(t, w.familyId);
    const token = await seedLink(t, w);
    await t.app.listen(0, '127.0.0.1');
    const { port } = t.server.address() as AddressInfo;
    const browser = await chromium.launch(installed ? { executablePath } : {});
    try {
      const page = await browser.newPage();
      const messages: string[] = [];
      page.on('console', (message) => messages.push(message.text!()));
      page.on('pageerror', (error) => messages.push(String(error)));
      const response = await page.goto(`http://127.0.0.1:${port}/e/${token}`);
      expect(response!.headers()['content-security-policy']).toContain("style-src 'nonce-");
      await page.click('a.jump');
      const styled = await page.evaluate<string>(
        'getComputedStyle(document.querySelector("header")).backgroundColor',
      );
      expect(styled).not.toBe('rgba(0, 0, 0, 0)');
      expect(messages.filter((m) => /content security policy|refused/i.test(m))).toEqual([]);
    } finally {
      await browser.close();
    }
  });
});
