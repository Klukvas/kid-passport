import { brand } from '../../../config/brand.js';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, FIELD_ERROR_CODES, LOCALES, SECTION_IDS, resources } from '../src/index.js';

type Tree = { readonly [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const PLURAL = /_(zero|one|two|few|many|other)$/;
const flat = {
  uk: flatten(resources.uk),
  pl: flatten(resources.pl),
  en: flatten(resources.en),
};
const baseKeys = (entries: Map<string, string>) =>
  [...new Set([...entries.keys()].map((key) => key.replace(PLURAL, '')))].sort();
const variables = (entries: Map<string, string>, base: string) =>
  [
    ...new Set(
      [...entries]
        .filter(([key]) => key.replace(PLURAL, '') === base)
        .flatMap(([, text]) => [...text.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1])),
    ),
  ].sort();

const matching = (pattern: RegExp, entries: Map<string, string>, prefix = '') =>
  [...entries].filter(([key, text]) => key.startsWith(prefix) && pattern.test(text));

describe('dictionaries', () => {
  it('have the same keys in every locale', () => {
    expect(baseKeys(flat.uk)).toEqual(baseKeys(flat.en));
    expect(baseKeys(flat.pl)).toEqual(baseKeys(flat.en));
  });

  it('use the same interpolation variables', () => {
    for (const base of baseKeys(flat.en)) {
      expect(variables(flat.uk, base), `uk ${base}`).toEqual(variables(flat.en, base));
      expect(variables(flat.pl, base), `pl ${base}`).toEqual(variables(flat.en, base));
    }
  });

  it.each(LOCALES)('provide every plural form in %s', (locale) => {
    const entries = flat[locale];
    const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    const plurals = new Set(
      [...entries.keys()].filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')),
    );
    expect(plurals.size).toBeGreaterThan(0);
    for (const base of plurals) {
      const forms = [...entries.keys()]
        .filter((k) => PLURAL.test(k) && k.replace(PLURAL, '') === base)
        .map((k) => k.slice(base.length + 1));
      expect(forms.sort(), base).toEqual([...categories].sort());
    }
  });

  it.each(LOCALES)('have no empty text, emoji or brand name in %s', (locale) => {
    for (const [key, text] of flat[locale]) {
      expect(text.trim(), key).not.toBe('');
      expect(text, key).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text.toLowerCase(), key).not.toContain(brand.name.toLowerCase());
      expect(text.toLowerCase(), key).not.toContain(brand.domain);
    }
  });

  it.each(LOCALES)('never call anything overdue or missed in %s', (locale) => {
    const banned = /overdue|missed|простроч|пропущ|zaległ|przeterminow|pominięt|po terminie/i;
    expect(matching(banned, flat[locale])).toEqual([]);
  });

  it('cover every error code, field code and invite section', () => {
    for (const code of ERROR_CODES) expect(flat.en.has(`errors.${code}`), code).toBe(true);
    for (const code of FIELD_ERROR_CODES) {
      expect(flat.en.has(`errors.fields.${code}`), code).toBe(true);
    }
    for (const id of SECTION_IDS) expect(flat.en.has(`invites.sections.${id}`), id).toBe(true);
  });
});

// Store rules: Android is consumption-only, iOS must not point to the website.
const PURCHASE =
  /price|cost|buy|purchase|pay|subscri|\$|\d\s?(usd|zł|грн)|ціна|цін[иу]|кошту|купи|купу|покуп|оплат|платн|підписк|передплат|cena|ceny|cenę|kup|zakup|płat|opłat|subskry/i;
const WEBSITE =
  /website|web site|\bsite\b|online at|https?:|www\.|сайт|веб|stron[aieęy] internetow|witryn/i;

describe('store wording', () => {
  // `plan.names.free` is left out on purpose: it speaks of payment, so Android must never render it.
  it.each(LOCALES)('keeps Android plan screens free of purchase words in %s', (locale) => {
    const shown = [
      ...matching(/./, flat[locale], 'plan.android.'),
      ...matching(/./, flat[locale], 'plan.badge'),
      ...matching(/./, flat[locale], 'plan.names.').filter(([key]) => key !== 'plan.names.free'),
      ...matching(/./, flat[locale], 'plan.features.'),
      ...matching(/./, flat[locale], 'errors.PLAN_'),
    ];
    expect(shown.length).toBeGreaterThan(8);
    for (const [key, text] of shown) {
      expect(text, key).not.toMatch(PURCHASE);
      expect(text, key).not.toMatch(WEBSITE);
    }
  });

  it.each(LOCALES)('never mentions a website in the app texts in %s', (locale) => {
    const appTexts = new Map([...flat[locale]].filter(([key]) => !key.startsWith('billing.')));
    expect(matching(WEBSITE, appTexts)).toEqual([]);
  });
});
