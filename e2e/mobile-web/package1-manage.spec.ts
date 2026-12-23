import { expect, test, type Page } from '@playwright/test';
import { mailedCode } from '../support/api';
import { seedFamily } from '../support/seed';

const CHILD = 'Марко';

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).last();
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true }).last();
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).last();
const back = (page: Page) => button(page, 'Назад').click();
const save = (page: Page) => button(page, 'Зберегти').click();
/** Saves and waits until the form has left: the list under it updates a moment earlier. */
async function saveAndClose(page: Page) {
  await save(page);
  await expect(page).not.toHaveURL(/\/record/);
}
const text = (page: Page, value: string | RegExp) => page.getByText(value, { exact: true }).last();

/** Deletes what the open form shows, after the confirmation. */
async function remove(page: Page) {
  await button(page, 'Видалити').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Видалити', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await button(page, 'Почати').click();
  await field(page, 'Електронна пошта').fill(email);
  await button(page, 'Отримати код').click();
  await page.getByLabel('Код із листа').fill(await mailedCode(email, 1));
}

async function openChild(page: Page) {
  await button(page, new RegExp(`^${CHILD}, `)).click();
  await expect(heading(page, 'Паспорт дитини')).toBeVisible();
}

async function pick(page: Page, label: string, option: string) {
  // The list row underneath has the same name: wait for the form to cover it.
  await expect(button(page, 'Зберегти')).toBeVisible();
  await button(page, new RegExp(`^${label}, `)).click();
  await page.getByRole('radio', { name: option }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('edits and deletes allergies, medicines and conditions', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  await seed.post(`${seed.child}/allergies`, { allergen: 'Арахіс' });
  await seed.post(`${seed.child}/medications`, { name: 'Вітамін D' });
  await seed.post(`${seed.child}/conditions`, { text: 'Носить окуляри' });
  await signIn(page, seed.email);
  await openChild(page);

  await button(page, /^Алергії, /).click();
  await button(page, 'Змінити: Арахіс').click();
  await field(page, 'На що').fill('Мед');
  await save(page);
  await expect(heading(page, 'Мед')).toBeVisible();
  await button(page, 'Змінити: Мед').click();
  await remove(page);
  await expect(text(page, 'Алергії не вказані.')).toBeVisible();
  await back(page);

  await button(page, /^Ліки та особливості/).click();
  await button(page, /^Вітамін D/).click();
  await field(page, 'Назва').fill('Залізо');
  await save(page);
  await button(page, /^Залізо/).click();
  await remove(page);
  await expect(button(page, /^Залізо/)).toHaveCount(0);
  await button(page, /^Носить окуляри/).click();
  await field(page, 'Опис своїми словами').fill('Плоскостопість');
  await save(page);
  await button(page, /^Плоскостопість/).click();
  await remove(page);
  await expect(button(page, /^Плоскостопість/)).toHaveCount(0);

  for (const list of ['allergies', 'medications', 'conditions'] as const) {
    expect((await seed.get(`${seed.child}/${list}`))[list]).toEqual([]);
  }
});

test('changes and clears the blood group and the notes', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, /^Ліки та особливості/).click();

  const stored = async () =>
    ((await seed.get(`${seed.family}/children`)).children as Record<string, unknown>[])[0]!;
  await button(page, /^Група крові/).click();
  await pick(page, 'Група крові', 'A (II) Rh+');
  await saveAndClose(page);
  await expect(button(page, /^Група крові, A \(II\) Rh\+/)).toBeVisible();
  await button(page, /^Група крові/).click();
  await pick(page, 'Група крові', 'Не вказано');
  await saveAndClose(page);
  await expect(button(page, /^Група крові, Не вказано/)).toBeVisible();
  expect((await stored()).bloodGroup).toBeNull();

  await button(page, /^Нотатки/).click();
  await field(page, 'Нотатки').fill('Спить з ведмедиком');
  await saveAndClose(page);
  await expect(button(page, /^Нотатки, Спить з ведмедиком/)).toBeVisible();
  await button(page, /^Нотатки/).click();
  await field(page, 'Нотатки').fill('');
  await saveAndClose(page);
  await expect(button(page, /^Нотатки, Не вказано/)).toBeVisible();
  expect((await stored()).notes).toBeNull();
});

test('reads a typed time, then edits and deletes a visit', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, /^Лікарі та візити/).click();
  await button(page, 'Додати візит').click();
  await field(page, 'Причина візиту').fill('Огляд');
  await field(page, 'Час (необов’язково)').fill('2575');
  await save(page);
  await expect(page.getByRole('alert').last()).toContainText('Введіть час');
  await expect(field(page, 'Причина візиту')).toHaveValue('Огляд');
  await field(page, 'Час (необов’язково)').fill('930');
  await save(page);
  await expect(button(page, /, 09:30/)).toBeVisible();

  await button(page, /, 09:30/).click();
  await field(page, 'Час (необов’язково)').fill('14.05');
  await field(page, 'Причина візиту').fill('Кашель');
  await save(page);
  await button(page, /, 14:05/).click();
  await remove(page);
  await expect(text(page, 'Візитів ще немає.')).toBeVisible();
  expect((await seed.get(`${seed.child}/visits`)).visits).toEqual([]);
});

test('edits, deletes and archives doctors, and edits and deletes a contact', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  const visited = await seed.post(`${seed.family}/doctors`, { name: 'Мельник Ірина' });
  await seed.post(`${seed.family}/doctors`, { name: 'Шевчук Олег' });
  await seed.post(`${seed.child}/visits`, { visitOn: '2026-01-10', doctorId: visited.id });
  await seed.post(`${seed.family}/emergency-contacts`, {
    name: 'Оксана',
    relationKey: 'mother',
    phone: '+380000000001',
  });
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, /^Лікарі та візити/).click();
  await button(page, /^Лікарі$/).click();

  await button(page, 'Змінити: Шевчук Олег').click();
  await field(page, 'Спеціальність').fill('Ортопед');
  await save(page);
  await expect(text(page, 'Ортопед')).toBeVisible();
  await button(page, 'Змінити: Шевчук Олег').click();
  await remove(page);
  await expect(heading(page, 'Шевчук Олег')).toHaveCount(0);

  // A doctor with a visit moves to the archive and keeps the history.
  await button(page, 'Змінити: Мельник Ірина').click();
  await remove(page);
  await expect(heading(page, 'Архів')).toBeVisible();
  await expect(heading(page, 'Мельник Ірина')).toBeVisible();
  await expect(button(page, 'Змінити: Мельник Ірина')).toHaveCount(0);
  await back(page);
  await expect(page.getByText('Мельник Ірина').last()).toBeVisible();
  await back(page);

  await button(page, 'Екстрена картка').click();
  await button(page, 'Змінити контакт: Оксана').click();
  await field(page, 'Ім’я').fill('Галина');
  await save(page);
  await button(page, 'Змінити контакт: Галина').click();
  await remove(page);
  await expect(text(page, 'Контакти ще не додані.')).toBeVisible();
});

/** A picture of any colour, made by the browser itself. */
const picture = async (page: Page, colour: string) => {
  const url = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png');
  }, colour);
  return {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(url.split(',')[1]!, 'base64'),
  };
};

test('uploads, replaces and removes the photo', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, 'Дані дитини').click();
  const choose = async (label: string, colour: string) => {
    await button(page, label).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Вибрати з галереї').click();
    const uploaded = page.waitForResponse((r) => r.request().method() === 'PUT');
    await (await chooser).setFiles(await picture(page, colour));
    expect((await uploaded).status()).toBe(200);
  };
  const stored = async () => (await seed.bytes(`${seed.child}/photo`)).toString('base64');
  const shown = page.locator('img[src^="data:image/jpeg;base64,"]');

  await choose('Додати фото', '#c00000');
  await expect(shown.last()).toBeAttached();
  const first = await stored();
  await choose('Змінити фото', '#0000c0');
  await expect.poll(stored).not.toBe(first);
  await expect
    .poll(() => shown.last().getAttribute('src'))
    .toBe(`data:image/jpeg;base64,${await stored()}`);

  await button(page, 'Змінити фото').click();
  await button(page, 'Прибрати фото').click();
  await expect(button(page, 'Додати фото')).toBeVisible();
  await expect(shown).toHaveCount(0);
});

test('stores one entry however fast the button is tapped', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, /^Алергії, /).click();
  await button(page, 'Додати алергію').click();
  await field(page, 'На що').fill('Мед');
  await button(page, 'Зберегти').dblclick();
  await expect(heading(page, 'Мед')).toBeVisible();
  expect((await seed.get(`${seed.child}/allergies`)).allergies).toHaveLength(1);
});

test('explains a full list and a busy server, keeping what was typed', async ({ page }) => {
  const seed = await seedFamily(CHILD);
  for (let index = 0; index < 50; index += 1) {
    await seed.post(`${seed.family}/emergency-contacts`, {
      name: `Контакт ${index}`,
      relationKey: 'other',
      phone: '+380000000001',
    });
  }
  await signIn(page, seed.email);
  await openChild(page);
  await button(page, 'Екстрена картка').click();
  await button(page, 'Додати контакт').click();
  await field(page, 'Ім’я').fill('Зайвий');
  await field(page, 'Телефон').fill('+380000000002');
  await save(page);
  await expect(page.getByRole('alert').last()).toContainText('максимальна кількість');
  await expect(field(page, 'Ім’я')).toHaveValue('Зайвий');
  await back(page);
  await back(page);

  await button(page, /^Алергії, /).click();
  await button(page, 'Додати алергію').click();
  await page.route('**/allergies', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          headers: { 'retry-after': '5' },
          body: JSON.stringify({ error: { code: 'UNAVAILABLE', requestId: 'busy' } }),
        })
      : route.continue(),
  );
  await field(page, 'На що').fill('Мед');
  await save(page);
  await expect(page.getByRole('alert').last()).toContainText('перевантажений');
  await expect(field(page, 'На що')).toHaveValue('Мед');
  await page.unroute('**/allergies');
  await save(page);
  await expect(heading(page, 'Мед')).toBeVisible();
});

test('offers a way out of an unreadable keychain', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { kpBrokenKeychain: true }));
  await page.goto('/');
  await button(page, 'Вийти та стерти з пристрою').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
