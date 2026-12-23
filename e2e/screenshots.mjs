/* global document, getComputedStyle -- used inside page.evaluate */
// Screenshots of the sign-in screens and the gallery. Needs `node e2e/support/export.mjs` first.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { PORTS } from './ports.mjs';
import { launchOptions } from './support/browser.mjs';
import { mockAuthApi } from './support/mockApi.mjs';
import { serveMobile } from './support/serve.mjs';

const out = fileURLToPath(new URL('../docs/plan/evidence/0D/', import.meta.url));
const base = `http://127.0.0.1:${PORTS.mobile}`;
// Optional filters: a variant tag prefix, then screen names such as `code,gallery-qr`.
const [only, screens] = [process.argv[2], process.argv[3]?.split(',')];
mkdirSync(out, { recursive: true });

const SIZES = { 375: [375, 812], 430: [430, 932], tablet: [820, 1180] };
const VARIANTS = [
  ...Object.keys(SIZES).flatMap((size) =>
    ['light', 'dark'].map((scheme) => ({ size, scheme, scale: 1 })),
  ),
  { size: '375', scheme: 'light', scale: 2 },
];
const GALLERY = ['covers', 'page', 'controls', 'feedback', 'records', 'qr'];

const server = await serveMobile();
const browser = await chromium.launch(launchOptions);
const errors = [];

async function open({ size, scheme, scale, locale = 'uk-UA', mock }) {
  const [width, height] = SIZES[size];
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    locale,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await mockAuthApi(page, mock);
  const go = (path) =>
    page.goto(`${base}${path}${path.includes('?') ? '&' : '?'}textScale=${scale}`);
  return { context, page, go, width, height };
}

/** The app scrolls inside its own view, so the viewport grows to show all of it. */
async function shoot({ page, width, height }, name) {
  if (screens && !screens.some((screen) => name.startsWith(`${screen}-`))) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  const overflow = await page.evaluate(() =>
    Math.max(
      0,
      ...[...document.querySelectorAll('div')].map((e) =>
        getComputedStyle(e).overflowY === 'auto' ? e.scrollHeight - e.clientHeight : 0,
      ),
    ),
  );
  if (overflow > 0) await page.setViewportSize({ width, height: height + overflow });
  await page.screenshot({ path: `${out}${name}.jpg`, type: 'jpeg', quality: 60 });
  if (overflow > 0) await page.setViewportSize({ width, height });
}

for (const variant of VARIANTS) {
  const tag = `${variant.size}-${variant.scheme}${variant.scale > 1 ? '-200' : ''}`;
  if (only && !tag.startsWith(only)) continue;
  const run = await open(variant);
  const { page, go } = run;
  await go('/welcome');
  await page.getByRole('button', { name: 'Почати' }).waitFor();
  await shoot(run, `welcome-${tag}`);
  await page.getByRole('button', { name: 'Почати' }).click();
  if (variant.scale > 1) {
    await page.getByLabel('Електронна пошта').fill('oksana');
    await page.getByRole('button', { name: 'Отримати код' }).click();
    await page.getByRole('alert').waitFor();
    await shoot(run, `email-error-${tag}`);
  }
  await page.getByLabel('Електронна пошта').fill('oksana@example.com');
  await shoot(run, `email-${tag}`);
  await page.getByRole('button', { name: 'Отримати код' }).click();
  await page.getByLabel('Код із листа').fill('123');
  await shoot(run, `code-${tag}`);
  await page.getByLabel('Код із листа').fill('123456');
  await page.getByRole('button', { name: 'Налаштування' }).waitFor();
  await shoot(run, `home-${tag}`);
  // In-app navigation: the web build keeps the session in memory only.
  await page.getByRole('button', { name: 'Налаштування' }).click();
  for (const [row, name] of [
    ['Мова', 'language'],
    ['Блокування застосунку', 'lock'],
    ['Нагадування', 'stub'],
  ]) {
    await page.getByRole('button', { name: row, exact: true }).click();
    await page.waitForTimeout(500);
    await shoot(run, `${name}-${tag}`);
    await page.getByRole('button', { name: 'Назад' }).first().click();
    // The history step has to finish before the next full load.
    await page.getByRole('heading', { name: 'Налаштування' }).waitFor();
  }
  for (const section of GALLERY) {
    await go(`/gallery?section=${section}`);
    await page.getByRole('heading', { name: section }).waitFor();
    await shoot(run, `gallery-${section}-${tag}`);
  }
  await run.context.close();
}

await browser.close();
server.close();
if (errors.length) console.log(`Page errors:\n${[...new Set(errors)].join('\n')}`);
