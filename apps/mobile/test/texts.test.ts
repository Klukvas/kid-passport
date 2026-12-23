/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { resources } from '@kp/shared';

const root = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

// The development gallery holds synthetic sample data.
const files = [...sources('app'), ...sources('src')].filter((f) => !f.startsWith('src/dev/'));

function lookup(namespace: string, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      (resources.uk as Record<string, unknown>)[namespace],
    );
}

it('has no interface text outside the dictionaries', () => {
  const hardcoded = files.filter((file) =>
    /[\u0400-\u04FF\u0100-\u017F]/.test(readFileSync(join(root, file), 'utf8')),
  );
  expect(hardcoded).toEqual([]);
});

it('uses only keys that the dictionaries have', () => {
  const missing: string[] = [];
  let checked = 0;
  for (const file of files.filter((f) => !f.endsWith('useText.ts'))) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const [, full = ''] of source.matchAll(/\bt\('([\w:.]+)'/g)) {
      const [namespace = '', key = ''] = full.includes(':') ? full.split(':') : ['common', full];
      checked += 1;
      if (lookup(namespace, key) === undefined && lookup(namespace, `${key}_one`) === undefined) {
        missing.push(`${relative(root, join(root, file))}: ${full}`);
      }
    }
  }
  expect(checked).toBeGreaterThan(60);
  expect(missing).toEqual([]);
});

it('has every route of the plan', () => {
  const routes = [
    '(auth)/welcome',
    '(auth)/email',
    '(auth)/code',
    ...['child', 'allergies', 'vaccinations', 'doctors', 'invite'].map((s) => `(onboarding)/${s}`),
    ...['index', 'calendar', 'documents', 'family'].map((s) => `(tabs)/${s}`),
    ...[
      'index',
      'allergies',
      'health',
      'visits',
      'emergency',
      'vaccinations',
      'documents',
      'parse',
      'sizes',
      'gifts',
      'activities',
    ].map((s) => `child/[id]/${s}`),
    'invite/[token]',
    'members/index',
    'members/[id]',
    'audit',
    'ownership',
    ...[
      'language',
      'lock',
      'consents',
      'reminders',
      'subscription',
      'export',
      'deletion',
      'passkeys',
    ].map((s) => `settings/${s}`),
  ];
  // Top-level signed-in routes may live in the protected (app) group.
  const addresses = files.map((file) => file.replace('/(app)/', '/'));
  for (const route of routes) expect(addresses).toContain(`app/${route}.tsx`);
});
