import { describe, expect, it } from 'vitest';
import { negotiateLocale, switchLocale } from '../lib/locale';
import { securityHeaders } from '../lib/security';
import { config } from '../proxy';
import { themeCss } from '../lib/theme';
import { translator } from '../lib/i18n';

describe('locales', () => {
  it('follows the browser and falls back to Ukrainian', () => {
    expect(negotiateLocale('pl-PL,pl;q=0.9,en;q=0.8')).toBe('pl');
    expect(negotiateLocale('de;q=0.9,en;q=0.5,pl;q=0.7')).toBe('pl');
    expect(negotiateLocale('de')).toBe('uk');
    expect(negotiateLocale(null)).toBe('uk');
  });

  it('keeps the page when the language changes', () => {
    expect(switchLocale('/uk/plain/help', 'pl')).toBe('/pl/plain/help');
    expect(switchLocale('/uk', 'en')).toBe('/en');
  });

  it('translates from the shared dictionaries', () => {
    expect(translator('en')('auth:signIn')).toBe('Sign in');
    expect(translator('en')('states.loading')).toBe('Loading');
  });
});

it('sends a strict policy without inline allowances in production', () => {
  const csp = securityHeaders('abc', false)['Content-Security-Policy'];
  expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toMatch(/unsafe/);
});

it('takes the colours from the shared tokens', () => {
  expect(themeCss).toContain('--on-primary:');
  expect(themeCss).toContain('prefers-color-scheme:dark');
});

it('leaves /.well-known alone, without a language redirect', () => {
  const [matcher = ''] = config.matcher;
  const pattern = new RegExp(`^${matcher}$`);
  expect(pattern.test('/.well-known/apple-app-site-association')).toBe(false);
  expect(pattern.test('/help')).toBe(true);
});
