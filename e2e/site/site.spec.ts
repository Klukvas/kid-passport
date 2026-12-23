import { expect, test } from '@playwright/test';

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
  const ID = '11111111-1111-4111-8111-111111111111';
  let csrfSent: string | undefined;
  await page.route('**/api/auth/code', (route) =>
    route.fulfill({ status: 202, json: { challengeId: ID, codeLength: 6 } }),
  );
  await page.route('**/api/auth/verify', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ client: 'web', code: '123456' });
    return route.fulfill({
      json: {
        csrfToken: 'synthetic-csrf',
        user: {
          id: ID,
          email: 'oksana@example.com',
          locale: 'uk',
          timezone: 'Europe/Kyiv',
          reminderTime: '09:00',
          marketingOptIn: false,
        },
      },
    });
  });
  await page.route('**/api/auth/csrf', (route) =>
    route.fulfill({ json: { csrfToken: 'synthetic-csrf' } }),
  );
  await page.route('**/api/auth/logout', (route) => {
    csrfSent = route.request().headers()['x-csrf-token'];
    return route.fulfill({ status: 204 });
  });

  await page.goto('/uk/sign-in');
  await page.getByLabel('Електронна пошта').fill('oksana@example.com');
  await page.getByRole('button', { name: 'Отримати код' }).click();
  await page.getByLabel('Код із листа').fill('123456');
  await page.getByRole('button', { name: 'Увійти' }).click();
  await expect(page).toHaveURL(/\/uk\/account$/);
  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page).toHaveURL(/\/uk\/sign-in$/);
  expect(csrfSent).toBe('synthetic-csrf');
});
