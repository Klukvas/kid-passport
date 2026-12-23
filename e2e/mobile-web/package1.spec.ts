import { expect, test, type BrowserContext, type Page } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- a plain module without types.
// @ts-ignore
import { PORTS } from '../ports.mjs';
import { mailedCode, uniqueEmail } from '../support/api';

const CHILD = 'Олександра-Вероніка';
const ALLERGY = 'Арахіс';
const ACTION = 'Дати антигістамінний і дзвонити 103';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).first();

/** Every request that stores something, as the app sends it. */
function writes(page: Page): string[] {
  const sent: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' || !path.startsWith('/v1/') || path.startsWith('/v1/auth')) {
      return;
    }
    sent.push(`${request.method()} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`);
  });
  return sent;
}

async function signIn(page: Page) {
  const email = uniqueEmail();
  await page.goto('/');
  await button(page, 'Почати').click();
  await field(page, 'Електронна пошта').fill(email);
  await button(page, 'Отримати код').click();
  await page.getByLabel('Код із листа').fill(await mailedCode(email));
  await expect(heading(page, 'Ще немає жодної дитини')).toBeVisible();
}

async function pickDate(page: Page, label: string, value: string) {
  await button(page, new RegExp(`^${label}, `)).click();
  const input = page.locator(`input[type="date"][aria-label="${label}"]`);
  await input.fill(value);
  await input.blur();
}

/** Counts what a person does: a tap on a control, or a tap into a field before typing. */
function counter() {
  let taps = 0;
  return {
    async tap(target: ReturnType<typeof button>) {
      taps += 1;
      await target.click();
    },
    async type(target: ReturnType<typeof button>, text: string) {
      taps += 1;
      await target.fill(text);
    },
    add: (count: number) => (taps += count),
    get taps() {
      return taps;
    },
  };
}

/** "Later" on every step after the child. */
async function skipRest(page: Page) {
  await button(page, 'Пізніше').click();
  await expect(heading(page, 'Зроблені щеплення')).toBeVisible();
  await button(page, 'Позначу пізніше').click();
  await expect(heading(page, 'Ваші лікарі')).toBeVisible();
  await button(page, 'Пізніше').last().click();
}

async function onboard(page: Page) {
  const hand = counter();
  const started = Date.now();
  await hand.tap(button(page, 'Додати дитину'));
  await hand.type(field(page, 'Ім’я'), CHILD);
  await pickDate(page, 'Дата народження', '2020-04-12');
  // Opening the picker and choosing the day.
  hand.add(2);
  await hand.tap(button(page, 'Далі'));
  await expect(heading(page, 'Алергії')).toBeVisible();
  await hand.tap(page.getByRole('checkbox'));
  await hand.type(field(page, 'На що'), ALLERGY);
  await hand.type(field(page, 'Що робити (ваші слова)'), ACTION);
  await hand.tap(button(page, 'Далі'));
  await expect(heading(page, 'Зроблені щеплення')).toBeVisible();
  await hand.tap(button(page, 'Позначу пізніше'));
  await expect(heading(page, 'Ваші лікарі')).toBeVisible();
  await hand.type(field(page, 'Ім’я та прізвище'), 'Мельник Ірина Яківна');
  await hand.type(field(page, 'Телефон'), '+380 00 000 00 01');
  await hand.tap(button(page, 'Далі'));
  await expect(button(page, new RegExp(`^${CHILD}, `))).toBeVisible();
  return { taps: hand.taps, seconds: (Date.now() - started) / 1000 };
}

const openChild = async (page: Page) => {
  await button(page, new RegExp(`^${CHILD}, `)).click();
  await expect(heading(page, 'Паспорт дитини')).toBeVisible();
};
const back = (page: Page) => button(page, 'Назад').last().click();

test('onboards with consent, records a visit, keeps the card offline and shares it', async ({
  page,
  context,
  browser,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page);
  const sent = writes(page);
  const path = await onboard(page);
  test.info().annotations.push({
    type: 'onboarding',
    description: `${path.taps} taps, ${path.seconds.toFixed(1)} s`,
  });
  process.stdout.write(`onboarding: ${path.taps} taps, ${path.seconds.toFixed(1)} s (scripted)\n`);
  expect(sent).toContain('POST /v1/families/:id/consents');
  expect(sent.indexOf('POST /v1/families/:id/consents')).toBeLessThan(
    sent.indexOf('POST /v1/families/:id/children/:id/allergies'),
  );
  await expect(button(page, new RegExp(`Алергія: ${ALLERGY}`))).toBeVisible();

  // A visit with the doctor from onboarding and a next one to come.
  await openChild(page);
  await button(page, /^Лікарі та візити/).click();
  await button(page, 'Додати візит').click();
  await button(page, /^Лікар, /).click();
  await page.getByRole('radio', { name: 'Мельник Ірина Яківна' }).click();
  // The sheet gives the focus back as it closes.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await field(page, 'Причина візиту').fill('Плановий огляд');
  const year = new Date().getFullYear() + 1;
  await pickDate(page, 'Наступний візит', `${year}-01-21`);
  await button(page, 'Зберегти').click();
  await expect(page).toHaveURL(/\/visits$/);
  await expect(page.getByText('Плановий огляд')).toBeVisible();
  await back(page);
  await back(page);
  await expect(page.getByText(`Візит до лікаря, ${CHILD}`)).toBeVisible();

  // The card with the network gone.
  await openChild(page);
  await button(page, 'Екстрена картка').click();
  await expect(page.getByText(ACTION).first()).toBeVisible();
  await back(page);
  await back(page);
  await context.setOffline(true);
  await openChild(page);
  await button(page, 'Екстрена картка').click();
  await expect(page.getByText(ACTION).last()).toBeVisible();
  await expect(page.getByText(/Немає з’єднання/).last()).toBeVisible();
  await context.setOffline(false);

  // A link, opened by somebody without an account.
  await button(page, 'Створити посилання').click();
  await button(page, 'Копіювати посилання').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const address = `http://127.0.0.1:${PORTS.api}${new URL(copied).pathname}`;
  const stranger: BrowserContext = await browser.newContext({ javaScriptEnabled: false });
  const outside = await stranger.newPage();
  const opened = await outside.goto(address);
  expect(opened?.status()).toBe(200);
  await expect(outside.getByText(ALLERGY)).toBeVisible();
  await expect(outside.getByText(ACTION)).toBeVisible();

  await button(page, 'Відкликати посилання').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Відкликати посилання' }).click();
  await expect(page.getByText('Посилання вже не діє.')).toBeVisible();
  const refused = await outside.goto(address);
  expect(refused?.status()).toBe(404);
  await expect(outside.getByText(ALLERGY)).toHaveCount(0);
  await stranger.close();

  // Withdrawing the consent erases what was written under it.
  await back(page);
  await back(page);
  await button(page, 'Налаштування').click();
  await button(page, 'Згоди').click();
  await button(page, 'Відкликати згоду').click();
  await expect(page.getByRole('dialog')).toContainText(/Буде видалено 2 записи/);
  await button(page, 'Відкликати та видалити').click();
  await expect(page.getByText('Згоду відкликано.')).toBeVisible();
  await back(page);
  await back(page);
  await expect(button(page, new RegExp(`Алергія: ${ALLERGY}`))).toHaveCount(0);
  await openChild(page);
  await expect(button(page, /^Алергії, Алергії не вказані/)).toBeVisible();
});

test('lets every step after the child be skipped and stores nothing medical', async ({ page }) => {
  await signIn(page);
  const sent = writes(page);
  await button(page, 'Додати дитину').click();
  await field(page, 'Ім’я').fill(CHILD);
  await pickDate(page, 'Дата народження', '2020-04-12');
  await button(page, 'Далі').click();
  await expect(heading(page, 'Алергії')).toBeVisible();
  await skipRest(page);
  await expect(button(page, new RegExp(`^${CHILD}, `))).toBeVisible();
  expect(sent).toEqual(['POST /v1/families']);
});

test('sends nothing medical while the consent box is not ticked', async ({ page }) => {
  await signIn(page);
  await button(page, 'Додати дитину').click();
  await field(page, 'Ім’я').fill(CHILD);
  await pickDate(page, 'Дата народження', '2020-04-12');
  await button(page, 'Далі').click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  const sent = writes(page);
  await field(page, 'На що').fill(ALLERGY);
  await button(page, 'Далі').click();
  await expect(page.getByRole('alert')).toContainText('потрібна ваша згода');
  await expect(field(page, 'На що')).toHaveValue(ALLERGY);
  expect(sent).toEqual([]);
  await button(page, 'Пізніше').click();
  await expect(heading(page, 'Зроблені щеплення')).toBeVisible();
  expect(sent).toEqual([]);
});

test('keeps the free plan limit neutral', async ({ page }) => {
  await signIn(page);
  await button(page, 'Додати дитину').click();
  await field(page, 'Ім’я').fill(CHILD);
  await pickDate(page, 'Дата народження', '2020-04-12');
  await button(page, 'Далі').click();
  await skipRest(page);
  await button(page, 'Додати дитину').click();
  await expect(page.getByText('Доступно в тарифі «Сім’я»')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/\$|грн|zł|купити|оплат/i);
});
