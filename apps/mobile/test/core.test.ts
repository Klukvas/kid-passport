import { brand } from '@kp/config';
import { resolveLocale } from '../src/core/i18n/locale';
import { LOCK_AFTER_MS, shouldLock } from '../src/core/lock/policy';
import { routeTemplate, scrubEvent } from '../src/core/monitoring/scrub';
import { collectSlots } from '../src/core/slots/collect';
import { slotsFor } from '../src/core/slots/registry';
import { type FeatureSlots } from '../src/core/slots/types';
import { isCodeComplete, normaliseCode } from '../src/ui/codeInput';
import { coverTone } from '../src/ui/coverTones';

const Empty = () => null;

it('orders slots from features and rejects duplicate ids', () => {
  const features: FeatureSlots[] = [
    { home: [{ id: 'later', order: 2, Component: Empty }] },
    {},
    { home: [{ id: 'first', order: 1, Component: Empty }] },
  ];
  expect(collectSlots(features, 'home').map((slot) => slot.id)).toEqual(['first', 'later']);
  expect(collectSlots(features, 'child')).toEqual([]);
  expect(() => collectSlots([...features, ...features], 'home')).toThrow();
});

it('keeps the sections of the child card in order', () => {
  expect(slotsFor('child').map((slot) => slot.id)).toEqual([
    'passport',
    'emergency',
    'allergies',
    'health',
    'vaccinations',
    'visits',
  ]);
  expect(slotsFor('home').map((slot) => slot.id)).toEqual(['calendar-events']);
  for (const point of ['homeEmpty', 'settings', 'documentPicker'] as const) {
    expect(slotsFor(point)).toEqual([]);
  }
});

it('follows the device language and falls back to Ukrainian', () => {
  expect(resolveLocale('system', ['pl', 'en'])).toBe('pl');
  expect(resolveLocale('system', ['de', 'en'])).toBe('en');
  expect(resolveLocale('system', ['de', null])).toBe('uk');
  expect(resolveLocale('en', ['pl'])).toBe('en');
});

it('locks only after a minute in the background', () => {
  expect(shouldLock(true, 0, LOCK_AFTER_MS)).toBe(true);
  expect(shouldLock(true, 0, LOCK_AFTER_MS - 1)).toBe(false);
  expect(shouldLock(true, null, LOCK_AFTER_MS)).toBe(false);
  expect(shouldLock(false, 0, LOCK_AFTER_MS)).toBe(false);
});

it('cleans pasted codes', () => {
  expect(normaliseCode(' 123 456 7', 6)).toBe('123456');
  expect(normaliseCode('1234 5678-9012a', 12)).toBe('123456789012');
  expect(isCodeComplete('12345', 6)).toBe(false);
  expect(isCodeComplete('123456789012', 12)).toBe(true);
});

it('keeps personal data out of crash reports', () => {
  const event = scrubEvent({
    message: 'Oksana oksana@example.com',
    user: { email: 'oksana@example.com' },
    breadcrumbs: [{ message: 'peanut' }],
    request: { url: 'https://x/e/secret' },
    release: '1.0.0',
    tags: { code: 'X', route: '/e/secret-token?x=1', name: brand.name },
    exception: { values: [{ type: 'Error', value: 'peanut' }] },
  });
  expect(JSON.stringify(event)).not.toMatch(/oksana|peanut|secret/i);
  expect(event.tags).toEqual({ code: 'X', route: '/e/:token' });
  expect(routeTemplate('/families/11111111-1111-4111-8111-111111111111')).toBe('/families/:id');
});

it('gives the first six children different covers', () => {
  const looks = [0, 1, 2, 3, 4, 5].map((position) => coverTone(position).face);
  expect(new Set(looks).size).toBe(6);
});
