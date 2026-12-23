import { expect, test, type Page } from '@playwright/test';
import { mailedCode, otherCode, uniqueEmail } from '../support/api';

const FOREIGN = 'https://attacker.example';

async function askForCode(page: Page, email: string) {
  await page.goto('/uk/sign-in');
  await page.getByLabel('Електронна пошта').fill(email);
  await page.getByRole('button', { name: 'Отримати код' }).click();
  await expect(page.getByLabel('Код із листа')).toHaveAttribute('inputmode', 'numeric');
}

async function enterCode(page: Page, code: string) {
  await page.getByLabel('Код із листа').fill(code);
  await page.getByRole('button', { name: 'Увійти' }).click();
}

const sessionCookie = async (page: Page) =>
  (await page.context().cookies()).find((cookie) => cookie.name === '__Host-kp_session');

test('routes by language and sends security headers', async ({ page }) => {
  const response = await page.goto('/');
  await expect(page).toHaveURL(/\/uk$/);
  const headers = response?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  await page.getByRole('link', { name: 'Polski' }).click();
  await expect(page).toHaveURL(/\/pl$/);
});

test('plain pages lead nowhere but to other languages', async ({ page }) => {
  await page.goto('/uk/plain/help');
  const links = await page
    .getByRole('link')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')));
  expect(links.sort()).toEqual(['/en/plain/help', '/pl/plain/help', '/uk/plain/help']);
});

test('signs in with a cookie session and signs out with the CSRF token', async ({ page }) => {
  const email = uniqueEmail();
  await askForCode(page, email);
  const code = await mailedCode(email);
  await enterCode(page, otherCode(code));
  const alert = page.getByRole('alert').filter({ hasText: 'Код не підходить' });
  await expect(alert).toBeVisible();
  // The message belongs to the field, and the focus is back on it.
  const field = page.getByLabel('Код із листа');
  await expect(field).toHaveAccessibleDescription(/Код не підходить/);
  await expect(field).toBeFocused();
  await enterCode(page, code);
  await expect(page).toHaveURL(/\/uk\/account$/);
  expect(await sessionCookie(page)).toMatchObject({ httpOnly: true, secure: true, path: '/' });

  await expect(page).toHaveTitle(/^Кабінет — /);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Кабінет' })).toBeVisible();
  await page.goto('/uk/sign-in');
  await expect(page).toHaveURL(/\/uk\/account$/);

  const logout = page.waitForRequest('**/api/auth/logout');
  await page.getByRole('button', { name: 'Вийти' }).click();
  expect((await logout).headers()['x-csrf-token']).toBeTruthy();
  await expect(page).toHaveURL(/\/uk\/sign-in$/);
  expect(await sessionCookie(page)).toBeUndefined();
  await page.goto('/uk/account');
  await expect(page).toHaveURL(/\/uk\/sign-in$/);
});

test('refuses a foreign origin and a missing CSRF token', async ({ page }) => {
  const email = uniqueEmail();
  await askForCode(page, email);
  const code = await mailedCode(email);
  const challenge = await page.request.post('/api/auth/verify', {
    headers: { origin: FOREIGN },
    data: { challengeId: '11111111-1111-4111-8111-111111111111', email, code, client: 'web' },
  });
  expect(challenge.status()).toBe(403);
  expect(await sessionCookie(page)).toBeUndefined();

  await enterCode(page, code);
  await expect(page).toHaveURL(/\/uk\/account$/);
  const origin = new URL(page.url()).origin;
  const tokenResponse = await page.request.get('/api/auth/csrf');
  const { csrfToken } = (await tokenResponse.json()) as { csrfToken: string };

  const foreign = await page.request.post('/api/auth/logout', {
    headers: { origin: FOREIGN, 'x-csrf-token': csrfToken },
  });
  expect(foreign.status()).toBe(403);
  const forged = await page.request.post('/api/auth/logout', { headers: { origin } });
  expect(forged.status()).toBe(403);
  // Both were refused, so the session still works.
  expect((await page.request.get('/api/auth/csrf')).status()).toBe(200);
});

test('offers a retry and a way out when the account page cannot load', async ({ page }) => {
  const email = uniqueEmail();
  await askForCode(page, email);
  await enterCode(page, await mailedCode(email));
  await expect(page).toHaveURL(/\/uk\/account$/);

  // Mocked: the API cannot be made to fail on demand.
  await page.route('**/api/auth/csrf', (route) => route.fulfill({ status: 500, body: '' }));
  await page.reload();
  const retry = page.getByRole('button', { name: 'Спробувати ще раз' });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('button', { name: 'Вийти' })).toBeVisible();
  await page.unroute('**/api/auth/csrf');
  await retry.click();
  await expect(retry).toBeHidden();
  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page).toHaveURL(/\/uk\/sign-in$/);
});

test('answers an unknown address in the language of the path', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text());
  });
  const response = await page.goto('/pl/nie/ma/takiej');
  expect(response?.status()).toBe(404);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page).toHaveTitle(/^Nie znaleziono strony/);
  await expect(page.getByRole('banner')).toBeVisible();
  await page.getByRole('main').getByRole('link').click();
  await expect(page).toHaveURL(/\/pl$/);
  expect(violations).toEqual([]);
});

test('leaves well-known addresses without a language redirect', async ({ request }) => {
  const response = await request.get('/.well-known/missing', { maxRedirects: 0 });
  expect(response.status()).not.toBeGreaterThanOrEqual(500);
  expect(response.headers().location).toBeUndefined();
});
