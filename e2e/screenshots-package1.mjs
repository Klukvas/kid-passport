/* global document, getComputedStyle, window, PopStateEvent -- used inside the page */
// Screenshots of the package 1 screens against the real API. Needs `pnpm --filter api build`,
// `pnpm build:libs`, `node e2e/support/export.mjs` and a Postgres on POSTGRES_PORT.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { resources } from '../packages/shared/dist/index.js';
import { PORTS } from './ports.mjs';
import { launchOptions } from './support/browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}docs/plan/evidence/1/`;
const base = `http://127.0.0.1:${PORTS.mobile}`;
// Optional filter: a variant tag, such as `375-light`.
const only = process.argv[2];
// Low enough to keep the whole set under five megabytes.
const QUALITY = 68;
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

function call(path, { method = 'GET', body, token, from = '127.0.0.1' } = {}) {
  return new Promise((done, failed) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port: PORTS.api,
        localAddress: from,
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

async function mailedCode(email, after = 0) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const { messages } = await call(`/test/mailbox?to=${encodeURIComponent(email)}`);
    const code = messages.length > after ? messages.at(-1)?.code : undefined;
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
  { size: '375', scheme: 'light', scale: 1, lang: 'pl' },
];
const LOCALES = { uk: 'uk-UA', pl: 'pl-PL' };

/** What the parent types, in the language of the run. */
const TYPED = {
  uk: {
    child: 'Олександра-Вероніка Анастасія',
    allergen: 'Арахіс',
    reaction: 'Висип, набряк губ',
    action: 'Дати антигістамінний і дзвонити 103',
    doctor: 'Мельник Ірина Яківна',
    specialty: 'Педіатр',
    medicine: ['Вітамін D', '2 краплі зранку'],
    condition: 'Носить окуляри',
    reason: 'Плановий огляд',
    prescriptions: 'Більше пити, прийти за пів року',
    contact: 'Коваленко Оксана',
  },
  pl: {
    child: 'Aleksandra Weronika Anastazja',
    allergen: 'Orzeszki ziemne',
    reaction: 'Wysypka, obrzęk warg',
    action: 'Podać lek przeciwhistaminowy i dzwonić pod 112',
    doctor: 'Kowalska-Wiśniewska Małgorzata',
    specialty: 'Pediatra',
    medicine: ['Witamina D', '2 krople rano'],
    condition: 'Nosi okulary',
    reason: 'Bilans zdrowia',
    prescriptions: 'Więcej pić, przyjść za pół roku',
    contact: 'Nowak Katarzyna',
  },
};

/** `ns:key.path` in the language of the run, so that one script walks every language. */
const words = (lang) => (path) => {
  const [ns, keys] = path.split(':');
  const found = keys.split('.').reduce((node, key) => node[key], resources[lang][ns]);
  if (typeof found !== 'string') throw new Error(`no text for ${path}`);
  return found;
};

/** A button or row whose name begins so. */
const starts = (text) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

const tagOf = ({ size, scheme, scale, lang = 'uk' }) =>
  `${size}-${scheme}${scale > 1 ? '-200' : ''}${lang === 'uk' ? '' : `-${lang}`}`;

async function open(variant, prepare) {
  const { size, scheme, scale, lang = 'uk' } = variant;
  const [width, height] = SIZES[size];
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    locale: LOCALES[lang],
    reducedMotion: 'reduce',
  });
  if (prepare) await context.addInitScript(prepare);
  const page = await context.newPage();
  const tag = tagOf(variant);
  page.on('pageerror', (error) => errors.push(`${tag}: ${error.message}`));
  const last = (role, name) =>
    page.getByRole(role, { name, exact: typeof name === 'string' }).last();
  return {
    context,
    page,
    width,
    height,
    tag,
    scale,
    lang,
    t: words(lang),
    button: (name) => last('button', name),
    field: (name) => last('textbox', name),
    heading: (name) => last('heading', name),
  };
}

/** The app scrolls inside its own view, so the viewport grows to show all of it. */
async function shoot({ page, width, height, tag, t }, name, { grow = true } = {}) {
  // A passing toast must not cover what is being shown.
  await page.getByText(t('common:states.saved'), { exact: true }).waitFor({ state: 'hidden' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const overflow = grow
    ? await page.evaluate(() =>
        Math.max(
          0,
          ...[...document.querySelectorAll('div')].map((e) =>
            getComputedStyle(e).overflowY === 'auto' && e.checkVisibility()
              ? e.scrollHeight - e.clientHeight
              : 0,
          ),
        ),
      )
    : 0;
  if (overflow > 0) await page.setViewportSize({ width, height: height + overflow });
  await page.screenshot({
    path: `${out}${name}-${tag}.jpg`,
    type: 'jpeg',
    quality: QUALITY,
    scale: 'css',
  });
  if (overflow > 0) await page.setViewportSize({ width, height });
}

async function signIn({ page, t, scale, button, field }, email, after = 0) {
  await page.goto(`${base}/?textScale=${scale}`);
  await button(t('auth:start')).click();
  await field(t('auth:emailLabel')).fill(email);
  await button(t('auth:sendCode')).click();
  await page.getByLabel(t('auth:codeLabel')).fill(await mailedCode(email, after));
}

/** Every screen of the package, from the empty home on. */
async function walk(variant) {
  const shot = await open(variant);
  const { context, page, t, lang, button, field, heading } = shot;
  const typed = TYPED[lang];
  let token = '';
  page.on('response', async (response) => {
    if (response.url().endsWith('/v1/auth/verify')) token = (await response.json()).accessToken;
  });
  const take = (name, options) => shoot(shot, name, options);
  const back = async () => {
    await button(t('common:actions.back')).click();
    await page.waitForTimeout(400);
  };
  const enter = async (name, title = name) => {
    await button(name).click();
    await heading(title).waitFor();
  };
  const next = () => button(t('common:actions.next')).click();
  const child = () => button(starts(`${typed.child}, `));

  await signIn(shot, `shots-${randomUUID()}@example.com`.toLowerCase()).catch((error) => {
    throw new Error(`sign-in: ${error.message}`);
  });
  await heading(t('children:emptyTitle')).waitFor();
  await take('home-empty');

  await button(t('children:add')).click();
  await field(t('children:firstName')).fill(typed.child);
  await button(starts(`${t('children:birthDate')}, `)).click();
  const date = page.locator(`input[type="date"][aria-label="${t('children:birthDate')}"]`);
  await date.fill('2020-04-12');
  await date.blur();
  await take('onboarding-child');
  await next();
  await heading(t('onboarding:allergiesTitle')).waitFor();
  await field(t('health:allergies.allergen')).fill(typed.allergen);
  await field(t('health:allergies.reaction')).fill(typed.reaction);
  await field(t('health:allergies.actionParent')).fill(typed.action);
  await next();
  await page.getByRole('alert').first().waitFor();
  await take('onboarding-consent-missing');
  await page.getByRole('checkbox').click();
  await next();
  await heading(t('onboarding:vaccinationsTitle')).waitFor();
  await button(t('vaccinations:onboarding.later')).click();
  await heading(t('onboarding:doctorsTitle')).waitFor();
  await take('onboarding-doctors');
  await field(t('visits:doctors.name')).fill(typed.doctor);
  await field(t('visits:doctors.specialty')).fill(typed.specialty);
  await field(t('visits:doctors.phone')).fill('+380 00 000 00 01');
  await next();
  await child().waitFor();

  // The rest of the data arrives as a second device would write it.
  const access = await call('/me/access', { token });
  const F = `/families/${access.families[0].familyId}`;
  const { children } = await call(`${F}/children`, { token });
  const C = `${F}/children/${children[0].id}`;
  const { doctors } = await call(`${F}/doctors`, { token });
  const post = (path, body) => call(path, { method: 'POST', token, body });
  await post(`${C}/medications`, { name: typed.medicine[0], dosage: typed.medicine[1] });
  await post(`${C}/conditions`, { text: typed.condition });
  await call(`${C}/blood-group`, { method: 'PUT', token, body: { bloodGroup: 'A+' } });
  const year = new Date().getFullYear() + 1;
  await post(`${C}/visits`, {
    visitOn: '2026-05-14',
    doctorId: doctors[0].id,
    reason: typed.reason,
    prescriptions: typed.prescriptions,
    nextVisitOn: `${year}-01-21`,
    nextVisitTime: '10:30',
  });
  await post(`${F}/emergency-contacts`, {
    name: typed.contact,
    relationKey: 'mother',
    phone: '+380 00 000 00 02',
  });
  // Once what the app holds is no longer fresh, coming back online reads it all again.
  await page.waitForTimeout(31_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(2000);

  await enter(t('settings:title'));
  await take('settings');
  await enter(t('settings:language'));
  await take('language');
  await back();
  await enter(t('settings:appLock'));
  await take('lock');
  await back();
  await enter(t('settings:consents'));
  await take('consents');
  await button(t('consents:withdraw')).click();
  await page.getByRole('dialog').waitFor();
  await take('consents-withdraw', { grow: false });
  await button(t('common:actions.cancel')).click();
  await back();
  await back();

  await child().click();
  await heading(t('common:screens.child')).waitFor();
  await take('child');
  await enter(t('children:edit'));
  await take('child-edit');
  await back();
  await button(starts(`${t('health:allergies.title')}, `)).click();
  await button(t('health:allergies.add')).waitFor();
  await take('allergies');
  await button(t('health:allergies.add')).click();
  await button(t('common:actions.save')).click();
  await page.getByRole('alert').first().waitFor();
  await take('record-error');
  await back();
  await back();
  await button(starts(t('health:title'))).click();
  await page.getByText(typed.medicine[0]).last().waitFor();
  await take('health');
  await button(starts(`${t('children:bloodGroup')}, `)).click();
  await button(t('common:actions.save')).waitFor();
  await take('record-blood');
  await back();
  await back();
  await button(starts(t('visits:section'))).click();
  await page.getByText(typed.reason).last().waitFor();
  await take('visits');
  await enter(t('visits:add'));
  await field(t('visits:timeOptional')).fill('2575');
  await button(t('common:actions.save')).click();
  await page.getByRole('alert').first().waitFor();
  await take('visit-form');
  await field(t('visits:timeOptional')).fill('930');
  // Saving here also refreshes the upcoming list on home.
  await button(t('common:actions.save')).click();
  await page.waitForURL(/\/visits$/);
  await button(starts(t('visits:doctors.title'))).click();
  await page.getByText(typed.specialty).last().waitFor();
  await take('doctors');
  await enter(t('visits:doctors.add'));
  await take('doctor-form');
  await back();
  await back();
  await back();
  await button(t('emergency:title')).click();
  await button(t('emergency:link.create')).waitFor();
  await take('emergency');
  await button(t('emergency:link.create')).click();
  await button(t('emergency:link.copy')).waitFor();
  await take('emergency-link');
  await context.setOffline(true);
  await page.waitForTimeout(500);
  await take('emergency-offline');
  await context.setOffline(false);
  await button(t('emergency:addContact')).click();
  await take('contact-form');
  await back();
  await back();
  await back();
  await page
    .getByText(starts(t('visits:ticket').split('{{')[0]))
    .last()
    .waitFor();
  await take('home');
  await button(t('children:add')).click();
  await page.getByText(t('plan:android.title')).last().waitFor();
  await take('limit');
  await context.close();
}

/** Loading and error states of home, the child and the card, and the unreadable keychain. */
async function states(lang) {
  const email = `shots-${randomUUID()}@example.com`;
  const from = '127.0.0.2';
  const asked = await call('/auth/code', {
    method: 'POST',
    from,
    body: { email, locale: lang },
  });
  const code = await mailedCode(email);
  const { accessToken: token } = await call('/auth/verify', {
    method: 'POST',
    from,
    body: { challengeId: asked.challengeId, email, code, client: 'mobile' },
  });
  const child = { firstName: lang === 'pl' ? 'Zosia' : 'Марко', birthDate: '2020-04-12' };
  const created = await call('/families', { method: 'POST', token, body: { child } });

  let letters = 1;
  for (const state of ['loading', 'error']) {
    const shot = await open({ size: '375', scheme: 'light', scale: 1, lang });
    const { page, context, t } = shot;
    await page.route(/\/v1\/families\/[^/]+\/children(\/[^/]+\/emergency-card)?$/, (route) =>
      state === 'loading'
        ? undefined
        : route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: { code: 'INTERNAL', requestId: 'shot' } }),
          }),
    );
    // One code a minute for an address: the next browser waits its turn.
    if (letters > 1) await new Promise((done) => setTimeout(done, 61_000));
    await signIn(shot, email, letters);
    letters += 1;
    await shot.button(t('settings:title')).waitFor();
    const go = async (path) => {
      await page.evaluate((to) => {
        window.history.pushState({}, '', to);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, path);
      await page.waitForTimeout(1500);
    };
    await page.waitForTimeout(2000);
    await shoot(shot, `home-${state}`);
    await go(`/child/${created.child.id}`);
    await shoot(shot, `child-${state}`);
    await go(`/child/${created.child.id}/emergency`);
    await shot.heading(t('emergency:title')).waitFor();
    await shoot(shot, `card-${state}`);
    await context.close();
  }

  const shot = await open({ size: '375', scheme: 'light', scale: 1, lang }, () =>
    Object.assign(window, { kpBrokenKeychain: true }),
  );
  await shot.page.goto(`${base}/`);
  await shot.button(shot.t('common:erase.action')).waitFor();
  await shoot(shot, 'unreadable');
  await shot.button(shot.t('common:erase.action')).click();
  await shot.page.getByRole('dialog').waitFor();
  await shoot(shot, 'unreadable-erase', { grow: false });
  await shot.context.close();
}

try {
  const chosen = VARIANTS.filter((variant) => !only || tagOf(variant) === only);
  await Promise.all([
    ...chosen.map((variant) =>
      walk(variant).catch((error) => errors.push(`${tagOf(variant)}: ${error.message}`)),
    ),
    ...(only && only !== 'states' ? [] : ['uk', 'pl']).map((lang) =>
      states(lang).catch((error) => errors.push(`states ${lang}: ${error.message}`)),
    ),
  ]);
} finally {
  await browser.close();
  server.close();
  api.kill('SIGTERM');
}
if (errors.length) console.log(`Errors:\n${[...new Set(errors)].join('\n')}`);
