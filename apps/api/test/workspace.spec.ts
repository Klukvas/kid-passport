import { brand } from '@kp/config';
import { ERROR_CODES } from '@kp/shared';
import { expect, it } from 'vitest';

it('resolves the workspace libraries', () => {
  expect(brand.name).not.toBe('');
  expect(ERROR_CODES).toContain('PLAN_LIMIT');
});
