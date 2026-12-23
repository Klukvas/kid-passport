// Stands in for the sign-in routes while a run has no real API. Shapes follow packages/shared.
const ID = '11111111-1111-4111-8111-111111111111';

export async function mockAuthApi(page, { codeLength = 6, accept = true } = {}) {
  const json = (route, status, body) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('**/v1/auth/code', (route) => json(route, 202, { challengeId: ID, codeLength }));
  await page.route('**/v1/auth/verify', (route) =>
    accept
      ? json(route, 200, {
          accessToken: 'synthetic-access',
          accessExpiresAt: '2030-01-01T00:00:00.000Z',
          refreshToken: 'synthetic-refresh',
          user: {
            id: ID,
            email: 'oksana@example.com',
            locale: 'uk',
            timezone: 'Europe/Kyiv',
            reminderTime: '09:00',
            marketingOptIn: false,
          },
        })
      : json(route, 400, {
          error: {
            code: 'VALIDATION',
            requestId: 'synthetic',
            fields: [{ path: 'code', code: 'invalid_code' }],
          },
        }),
  );
  await page.route('**/v1/me/access', (route) => json(route, 200, { families: [] }));
  await page.route('**/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
}
