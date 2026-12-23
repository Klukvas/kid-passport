import { brand } from '../../config/brand';
import { expect, test } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- a plain module without types.
// @ts-ignore
import { mockAuthApi } from '../support/mockApi.mjs';

test('signs in with a code from e-mail', async ({ page }) => {
  await mockAuthApi(page);
  await page.goto('/');
  await expect(page.getByText(brand.name).first()).toBeVisible();
  await page.getByRole('button', { name: 'Почати' }).click();
  await page.getByLabel('Електронна пошта').fill('oksana@example.com');
  await page.getByRole('button', { name: 'Отримати код' }).click();
  // Six digits submit themselves, as autofill and paste do.
  await page.getByLabel('Код із листа').fill('123 456');
  await expect(page.getByRole('heading', { name: 'Сім’я' })).toBeVisible();
  await page.getByRole('button', { name: 'Налаштування' }).click();
  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page.getByRole('button', { name: 'Почати' })).toBeVisible();
});

test('shows why a code was refused', async ({ page }) => {
  await mockAuthApi(page, { accept: false });
  await page.goto('/email');
  await page.getByLabel('Електронна пошта').fill('oksana@example.com');
  await page.getByRole('button', { name: 'Отримати код' }).click();
  await page.getByLabel('Код із листа').fill('000000');
  await expect(page.getByRole('alert')).toContainText('Код не підходить');
});

test('keeps signed-in screens closed to visitors', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Почати' })).toBeVisible();
});
