import { brand } from '@kp/config';
import { resources } from '@kp/shared';
import { expect, it } from 'vitest';

it('resolves the workspace libraries', () => {
  expect(brand.domain).not.toBe('');
  expect(Object.keys(resources)).toEqual(['uk', 'pl', 'en']);
});
