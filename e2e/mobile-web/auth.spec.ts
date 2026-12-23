import { brand } from '../../config/brand';
import { expect, test, type Page } from '@playwright/test';
import { mailedCode, otherCode, secondDevice, uniqueEmail } from '../support/api';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- a plain module without types.
// @ts-ignore
import { mockAuthApi } from '../support/mockApi.mjs';

interface Probe {
  kpTest: { cachedFamilies(): string[]; cachedQueries(): number; lock(): void };
}

const welcome = (page: Page) => page.getByRole('button', { name: 'Почати' });
const codeInput = (page: Page) => page.getByLabel('Код із листа');
// Home is titled with the family's name, or the brand while there is none.
const signedIn = (page: Page) => page.getByRole('heading', { level: 1, name: brand.name });

async function askForCode(page: Page, email: string) {
  await page.goto('/');
  await expect(page.getByText(brand.name).first()).toBeVisible();
  await welcome(page).click();
  await page.getByLabel('Електронна пошта').fill(email);
  await page.getByRole('button', { name: 'Отримати код' }).click();
  await expect(codeInput(page)).toHaveAttribute('inputmode', 'numeric');
}

test('signs in with the mailed code and signs out', async ({ page }) => {
  const email = uniqueEmail();
  const other = await secondDevice(email);
  await askForCode(page, email);
  // Six digits submit themselves, as autofill and paste do.
  await codeInput(page).fill(await mailedCode(email, 1));
  await expect(signedIn(page)).toBeVisible();
  expect(await other.sessionCount()).toBe(2);
  await page.getByRole('button', { name: 'Налаштування' }).click();
  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(welcome(page)).toBeVisible();
  await expect.poll(() => other.sessionCount()).toBe(1);
});

test('refuses a wrong code and still accepts the right one', async ({ page }) => {
  const email = uniqueEmail();
  await askForCode(page, email);
  const code = await mailedCode(email);
  await codeInput(page).fill(otherCode(code));
  await expect(page.getByRole('alert')).toContainText('Код не підходить');
  await codeInput(page).fill(code);
  await expect(signedIn(page)).toBeVisible();
});

test('erases the cache when another device ends the session', async ({ page }) => {
  const email = uniqueEmail();
  const other = await secondDevice(email);
  await other.createFamily();
  await page.clock.install();
  await askForCode(page, email);
  await codeInput(page).fill(await mailedCode(email, 1));
  await expect(signedIn(page)).toBeVisible();
  const cached = () => page.evaluate(() => (window as unknown as Probe).kpTest.cachedFamilies());
  await expect.poll(async () => (await cached()).length).toBe(1);

  await other.signOutOthers();
  // Data goes stale, then coming back to the tab asks the server again.
  await page.clock.fastForward('00:31');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));

  await expect(welcome(page)).toBeVisible();
  await expect.poll(cached).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as Probe).kpTest.cachedQueries())).toBe(0);
});

test('keeps the keyboard inside the lock screen', async ({ page }) => {
  const email = uniqueEmail();
  await askForCode(page, email);
  await codeInput(page).fill(await mailedCode(email));
  await expect(signedIn(page)).toBeVisible();
  await page.evaluate(() => (window as unknown as Probe).kpTest.lock());

  const unlock = page.getByRole('button', { name: 'Розблокувати' });
  await expect(unlock).toBeFocused();
  const inside = new Set<string>();
  for (let press = 0; press < 6; press += 1) {
    await page.keyboard.press(press < 4 ? 'Tab' : 'Shift+Tab');
    inside.add(await page.evaluate(() => document.activeElement?.textContent ?? ''));
  }
  // Nothing of the screen behind, such as its settings button or tabs, ever had the focus.
  for (const text of inside) expect(['Розблокувати', 'Вийти']).toContain(text);
});

test('keeps signed-in screens closed to visitors', async ({ page }) => {
  await page.goto('/settings');
  await expect(welcome(page)).toBeVisible();
});

// Mocked: the API sends twelve digits only after many failures or to the store review login.
test('takes a twelve digit code on the numeric keyboard', async ({ page }) => {
  await mockAuthApi(page, { codeLength: 12 });
  await askForCode(page, uniqueEmail());
  await codeInput(page).fill('1234 5678 9012');
  await expect(codeInput(page)).toHaveValue('123456789012');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await expect(signedIn(page)).toBeVisible();
});
