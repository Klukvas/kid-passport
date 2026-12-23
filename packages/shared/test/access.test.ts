import { planLimits, planModeFor } from '../../../config/plans.js';
import { describe, expect, it } from 'vitest';
import {
  effectiveActiveChildId,
  isChildWritable,
  planOf,
  resolveAccess,
  type Entitlement,
  type FamilyState,
  type Resource,
} from '../src/index.js';

const now = new Date('2026-06-01T12:00:00Z');
const free: Entitlement = { accessUntil: null, now, limits: planLimits };
const paid: Entitlement = { ...free, accessUntil: new Date('2026-07-01T00:00:00Z') };
const lapsed: Entitlement = { ...free, accessUntil: now };

const child = (
  id: string,
  day: number,
  status: FamilyState['children'][number]['status'] = 'ACTIVE',
) => ({ id, status, createdAt: new Date(Date.UTC(2026, 0, day)) });

const family: FamilyState = {
  activeChildId: null,
  children: [child('second', 2), child('first', 1), child('archived', 0, 'ARCHIVED')],
};

const code = (entitlement: Entitlement, resource: Resource, state = family) => {
  const decision = resolveAccess(entitlement, state, resource);
  return decision.allowed ? 'ok' : decision.code;
};

describe('plan and active child', () => {
  it('ends the family plan at accessUntil', () => {
    expect([planOf(free), planOf(paid), planOf(lapsed)]).toEqual(['free', 'family', 'free']);
  });

  it('falls back to the first created active child', () => {
    expect(effectiveActiveChildId(family)).toBe('first');
    expect(effectiveActiveChildId({ ...family, activeChildId: 'second' })).toBe('second');
    expect(effectiveActiveChildId({ ...family, activeChildId: 'archived' })).toBe('first');
    expect(effectiveActiveChildId({ ...family, activeChildId: 'gone' })).toBe('first');
    expect(effectiveActiveChildId({ activeChildId: null, children: [] })).toBeNull();
  });

  it('keeps every active child writable only on the family plan', () => {
    expect(isChildWritable(paid, family, 'second')).toBe(true);
    expect(isChildWritable(free, family, 'second')).toBe(false);
    expect(isChildWritable(free, family, 'first')).toBe(true);
    expect(isChildWritable(paid, family, 'archived')).toBe(false);
  });
});

describe('resolveAccess', () => {
  it('gates the configured features behind the family plan', () => {
    for (const feature of [
      'sizes',
      'gifts',
      'activities',
      'documentParsing',
      'pdfSummary',
      'relativeAccess',
      'nannyAccess',
    ] as const) {
      const create: Resource = { operation: 'create', plan: planModeFor(feature) };
      expect(code(free, create), feature).toBe('PLAN_REQUIRED');
      expect(code(paid, create), feature).toBe('ok');
    }
  });

  it('never restricts reading or deleting', () => {
    for (const operation of ['read', 'delete'] as const) {
      for (const childId of ['second', 'archived', 'gone']) {
        expect(code(free, { operation, plan: ['FAM', 'RW'], childId })).toBe('ok');
      }
    }
  });

  it('applies the writable-child mode', () => {
    const update = (childId: string): Resource => ({ operation: 'update', plan: 'RW', childId });
    expect(code(free, update('first'))).toBe('ok');
    expect(code(free, update('second'))).toBe('CHILD_READ_ONLY');
    expect(code(paid, update('second'))).toBe('ok');
    expect(code(paid, update('archived'))).toBe('CHILD_READ_ONLY');
    expect(code(paid, update('gone'))).toBe('NOT_FOUND');
  });

  it('keeps safety fields editable on every plan but not for an inactive status', () => {
    const update = (childId: string, plan: Resource['plan']): Resource => ({
      operation: 'update',
      plan,
      childId,
      safety: true,
    });
    for (const plan of ['ANY', 'RW'] as const) {
      expect(code(free, update('second', plan))).toBe('ok');
      expect(code(lapsed, update('second', plan))).toBe('ok');
      expect(code(free, update('archived', plan))).toBe('CHILD_READ_ONLY');
    }
  });

  it('does not check the child status on ANY routes, so restore stays possible', () => {
    expect(code(free, { operation: 'create', plan: 'ANY', childId: 'archived' })).toBe('ok');
  });

  it('requires the family plan for FAM routes before looking at the child', () => {
    const create: Resource = { operation: 'create', plan: ['FAM', 'RW'], childId: 'second' };
    expect(code(free, create)).toBe('PLAN_REQUIRED');
    expect(code(lapsed, create)).toBe('PLAN_REQUIRED');
    expect(code(paid, create)).toBe('ok');
  });

  it.each([
    [free, { kind: 'children', activeCount: 0 }, 'ok'],
    [free, { kind: 'children', activeCount: 1 }, 'PLAN_LIMIT'],
    [paid, { kind: 'children', activeCount: 9 }, 'ok'],
    [free, { kind: 'documents', count: 9, usedBytes: 0, addedBytes: 1 }, 'ok'],
    [free, { kind: 'documents', count: 10, usedBytes: 0, addedBytes: 1 }, 'PLAN_LIMIT'],
    [paid, { kind: 'documents', count: 500, usedBytes: 0, addedBytes: 1 }, 'ok'],
    [paid, { kind: 'documents', count: 1, usedBytes: 5 * 1024 ** 3, addedBytes: 1 }, 'PLAN_LIMIT'],
    [free, { kind: 'documentEdit', rank: 9 }, 'ok'],
    [free, { kind: 'documentEdit', rank: 10 }, 'PLAN_LIMIT'],
    [paid, { kind: 'parse', usedThisMonth: 29 }, 'ok'],
    [paid, { kind: 'parse', usedThisMonth: 30 }, 'PLAN_LIMIT'],
    [free, { kind: 'parents', count: 1 }, 'ok'],
    [free, { kind: 'parents', count: 2 }, 'PARENT_LIMIT'],
    [paid, { kind: 'parents', count: 2 }, 'PARENT_LIMIT'],
  ] as const)('checks quota %#', (entitlement, quota, expected) => {
    expect(code(entitlement, { operation: 'create', plan: 'ANY', quota })).toBe(expected);
  });
});
