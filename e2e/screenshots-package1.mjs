/* global document, getComputedStyle -- used inside page.evaluate */
// Screenshots of the package 1 screens against the real API. Needs `pnpm --filter api build`,
// `node e2e/support/export.mjs` and a Postgres on POSTGRES_PORT.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { PORTS } from './ports.mjs';
import { launchOptions } from './support/browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}docs/plan/evidence/1/`;
const base = `http://127.0.0.1:${PORTS.mobile}`;
// Optional filter: a variant tag, such as `375-light`.
const only = process.argv[2];
mkdirSync(out, { recursive: true });

process.env.API_URL = `http://127.0.0.1:${PORTS.api}`;
const { serveMobile } = await import('./support/serve.mjs');

const api = spawn(
  'node',
  [`${root}apps/api/dist/scripts/e2e-server.js`, '--port', String(PORTS.api)],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);
await new Promise((done, failed) => {
  api.stdout.on('data', (data) => String(data).includes('ready') && done());
  api.on('exit', () => failed(new Error('the API did not start')));
});

const server = await serveMobile();
const browser = await chromium.launch(launchOptions);
const errors = [];

function call(path, { method = 'GET', body, token } = {}) {
  return new Promise((done, failed) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: PORTS.api,
        path: `/v1${path}`,
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      },
      (response) => {
        let text = '';
        response.on('data', (chunk) => (text += chunk));
        response.on('end', () => {
          if ((response.statusCode ?? 500) >= 400) failed(new Error(`${method} ${path} ${text}`));
          else done(text ? JSON.parse(text) : null);
        });
      },
    );
    outgoing.on('error', failed);
    outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function mailedCode(email) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const { messages } = await call(`/test/mailbox?to=${encodeURIComponent(email)}`);
    const code = messages.at(-1)?.code;
    if (code) return code;
    await new Promise((next) => setTimeout(next, 200));
  }
  throw new Error('no letter');
}

const SIZES = { 375: [375, 812], 430: [430, 932], tablet: [820, 1180] };
const VARIANTS = [
  { size: '375', scheme: 'light', scale: 1 },
  { size: '430', scheme: 'light', scale: 1 },
  { size: 'tablet', scheme: 'light', scale: 1 },
  { size: '375', scheme: 'dark', scale: 1 },
  { size: '375', scheme: 'light', scale: 2 },
];

async function run({ size, scheme, scale }) {
  const tag = `${size}-${scheme}${scale > 1 ? '-200' : ''}`;
  if (only && tag !== only) return;
  const [width, height] = SIZES[size];
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    locale: 'uk-UA',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`${tag}: ${error.message}`));
  let token = '';
  page.on('response', async (response) => {
    if (response.url().endsWith('/v1/auth/verify')) token = (await response.json()).accessToken;
  });

  /** The app scrolls inside its own view, so the viewport grows to show all of it. */
  const shoot = async (name) => {
    // A passing toast must not cover what is being shown.
    await page.getByText('Збережено', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByText('Посилання відкликано').waitFor({ state: 'hidden' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(() =>
      Math.max(
        0,
        ...[...document.querySelectorAll('div')].map((e) =>
          getComputedStyle(e).overflowY === 'auto' && e.checkVisibility()
            ? e.scrollHeight - e.clientHeight
            : 0,
        ),
      ),
    );
    if (overflow > 0) await page.setViewportSize({ width, height: height + overflow });
    await page.screenshot({
      path: `${out}${name}-${tag}.jpg`,
      type: 'jpeg',
      quality: 80,
      scale: 'css',
    });
    if (overflow > 0) await page.setViewportSize({ width, height });
  };

  const button = (name) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).last();
  const field = (name) => page.getByRole('textbox', { name, exact: true }).last();
  const heading = (name) => page.getByRole('heading', { name, exact: true }).last();
  const back = async () => {
    await button('Назад').click();
    await page.waitForTimeout(400);
  };
  const open = async (name, title) => {
    await button(name).click();
    await heading(title).waitFor();
  };

  const email = `shots-${randomUUID()}@example.com`;
  await page.goto(`${base}/?textScale=${scale}`);
  await button('Почати').click();
  await field('Електронна пошта').fill(email);
  await button('Отримати код').click();
  await page.getByLabel('Код із листа').fill(await mailedCode(email));
  await heading('Ще немає жодної дитини').waitFor();
  await shoot('home-empty');

  await button('Додати дитину').click();
  await field('Ім’я').fill('Олександра-Вероніка Анастасія');
  await button(/^Дата народження, /).click();
  const date = page.locator('input[type="date"][aria-label="Дата народження"]');
  await date.fill('2020-04-12');
  await date.blur();
  await shoot('onboarding-child');
  await button('Далі').click();
  await heading('Алергії').waitFor();
  await field('На що').fill('Арахіс');
  await field('Реакція').fill('Висип, набряк губ');
  await field('Що робити (ваші слова)').fill('Дати антигістамінний і дзвонити 103');
  await button('Далі').click();
  await page.getByRole('alert').first().waitFor();
  await shoot('onboarding-consent-missing');
  await page.getByRole('checkbox').click();
  await button('Далі').click();
  await heading('Ваші лікарі').waitFor();
  await shoot('onboarding-doctors');
  await field('Ім’я та прізвище').fill('Мельник Ірина Яківна');
  await field('Спеціальність').fill('Педіатр');
  await field('Телефон').fill('+380 00 000 00 01');
  await button('Далі').click();
  await button(/^Олександра-Вероніка Анастасія, /).waitFor();

  // The rest of the data arrives as a second device would write it.
  const access = await call('/me/access', { token });
  const F = `/families/${access.families[0].familyId}`;
  const { children } = await call(`${F}/children`, { token });
  const C = `${F}/children/${children[0].id}`;
  const { doctors } = await call(`${F}/doctors`, { token });
  const post = (path, body) => call(path, { method: 'POST', token, body });
  await post(`${C}/medications`, { name: 'Вітамін D', dosage: '2 краплі зранку' });
  await post(`${C}/conditions`, { text: 'Носить окуляри' });
  await call(`${C}/blood-group`, { method: 'PUT', token, body: { bloodGroup: 'A+' } });
  const year = new Date().getFullYear() + 1;
  await post(`${C}/visits`, {
    visitOn: '2026-05-14',
    doctorId: doctors[0].id,
    reason: 'Плановий огляд',
    prescriptions: 'Більше пити, прийти за пів року',
    nextVisitOn: `${year}-01-21`,
    nextVisitTime: '10:30',
  });
  await post(`${F}/emergency-contacts`, {
    name: 'Коваленко Оксана',
    relationKey: 'mother',
    phone: '+380 00 000 00 02',
  });
  // Once what the app holds is no longer fresh, coming back online reads it all again.
  await page.waitForTimeout(31_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(2000);
  await open('Налаштування', 'Налаштування');
  await open('Згоди', 'Згоди');
  await shoot('consents');
  await button('Відкликати згоду').click();
  await page.getByRole('dialog').waitFor();
  await page.waitForTimeout(500);
  await page.screenshot({
    path: `${out}consents-withdraw-${tag}.jpg`,
    type: 'jpeg',
    quality: 80,
    scale: 'css',
  });
  await button('Скасувати').click();
  await back();
  await back();

  await button(/^Олександра-Вероніка Анастасія, /).click();
  await heading('Паспорт дитини').waitFor();
  await shoot('child');
  await open('Дані дитини', 'Дані дитини');
  await shoot('child-edit');
  await back();
  await button(/^Алергії, /).click();
  await button('Додати алергію').waitFor();
  await shoot('allergies');
  await button('Додати алергію').click();
  await button('Зберегти').click();
  await page.getByRole('alert').first().waitFor();
  await shoot('record-error');
  await back();
  await back();
  await button(/^Ліки та особливості/).click();
  await page.getByText('Вітамін D').last().waitFor();
  await shoot('health');
  await back();
  await button(/^Лікарі та візити/).click();
  await page.getByText('Плановий огляд').last().waitFor();
  await shoot('visits');
  await open('Додати візит', 'Додати візит');
  await shoot('visit-form');
  // Saving here also refreshes the upcoming list on home.
  await button('Зберегти').click();
  await button('Додати візит').waitFor();
  await button(/^Лікарі/).click();
  await page.getByText('Педіатр').last().waitFor();
  await shoot('doctors');
  await open('Додати лікаря', 'Додати лікаря');
  await shoot('doctor-form');
  await back();
  await back();
  await back();
  await button('Екстрена картка').click();
  await button('Створити посилання').waitFor();
  await shoot('emergency');
  await button('Створити посилання').click();
  await button('Копіювати посилання').waitFor();
  await shoot('emergency-link');
  await context.setOffline(true);
  await page.waitForTimeout(500);
  await shoot('emergency-offline');
  await context.setOffline(false);
  await button('Додати контакт').click();
  await shoot('contact-form');
  await back();
  await back();
  await back();
  await page
    .getByText(/Візит до лікаря/)
    .last()
    .waitFor();
  await shoot('home');
  await button('Додати дитину').click();
  await page.getByText('Доступно в тарифі').last().waitFor();
  await shoot('limit');
  await back();
  await open('Налаштування', 'Налаштування');
  await shoot('settings');
  await context.close();
}

try {
  await Promise.all(
    VARIANTS.map((variant) =>
      run(variant).catch((error) =>
        errors.push(`${variant.size}-${variant.scheme}-${variant.scale}: ${error.message}`),
      ),
    ),
  );
} finally {
  await browser.close();
  server.close();
  api.kill('SIGTERM');
}
if (errors.length) console.log(`Errors:\n${[...new Set(errors)].join('\n')}`);
