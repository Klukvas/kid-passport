import {
  colors,
  DEFAULT_LOCALE,
  LOCALES,
  radii,
  resources,
  spacing,
  type Palette,
  type PublicEmergencyCard,
} from '@kp/shared';

/** Server-rendered HTML without scripts. Every value that a person typed goes through `text`. */

export type PageLocale = (typeof LOCALES)[number];

const NAMES: Record<PageLocale, string> = { uk: 'Українська', pl: 'Polski', en: 'English' };
const ROMAN: Record<string, string> = { O: 'I', A: 'II', B: 'III', AB: 'IV' };

const isLocale = (value: unknown): value is PageLocale =>
  (LOCALES as readonly unknown[]).includes(value);

/** The `lang` of the switcher, else the best match of `Accept-Language`. */
export function pageLocale(lang: unknown, acceptLanguage: string | undefined): PageLocale {
  if (isLocale(lang)) return lang;
  const preferred = (acceptLanguage ?? '')
    .split(',')
    .map((entry) => {
      const [tag = '', ...params] = entry.trim().toLowerCase().split(';');
      const quality = params.find((p) => p.trim().startsWith('q='));
      return { language: tag.split('-')[0], q: quality ? Number(quality.split('=')[1]) : 1 };
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q);
  return preferred.map((entry) => entry.language).find(isLocale) ?? DEFAULT_LOCALE;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const text = (value: string) => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);
/** Isolated, so that a right-to-left character in one value cannot reorder its neighbours. */
const typed = (value: string) => `<bdi>${text(value)}</bdi>`;
const fill = (template: string, name: string, value: string) =>
  template.replace(`{{${name}}}`, () => value);

/** Digits and a leading plus only; anything else cannot enter the link. */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  return digits ? `tel:${phone.trim().startsWith('+') ? '+' : ''}${digits}` : null;
}

function bloodGroup(locale: PageLocale, value: string): string {
  const group = value.slice(0, -1);
  const rh = `Rh${value.slice(-1)}`;
  return locale === 'uk' ? `${group} (${ROMAN[group]}) ${rh}` : `${group} ${rh}`;
}

const vars = (palette: Palette) =>
  Object.entries(palette)
    .map(([name, value]) => `--${name}:${value}`)
    .join(';');

// Spacing stays in pixels: paddings that grow with the text size would leave no room for it.
const px = (value: number) => `${value}px`;

const STYLE = `
:root{color-scheme:light dark;${vars(colors.light)}}
@media (prefers-color-scheme:dark){:root{${vars(colors.dark)}}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font:400 1rem/1.45 Onest,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere;hyphens:auto}
main{max-width:35rem;margin:0 auto;padding:${px(spacing[4])} ${px(spacing[5])} ${px(spacing[8])}}
main>*+*{margin-top:${px(spacing[3])}}
header,section{border-radius:${radii.lg}px;padding:${px(spacing[4])}}
header{background:var(--danger);color:var(--onDanger)}
section{background:var(--surface)}
.allergies{background:var(--accentSoft);border:2px solid var(--accent)}
.over,h2{font-size:min(.875rem,6vw);font-weight:700;letter-spacing:.06em;text-transform:uppercase}
h1{font-size:min(2.25rem,13vw);line-height:1.15;font-weight:800}
h2{margin-bottom:${px(spacing[2])}}
ul{list-style:none}
li+li{margin-top:${px(spacing[3])}}
.name{display:block;font-size:1.25rem;font-weight:700}
.big{font-size:1.5rem;font-weight:700}
a.call{display:block;min-height:3.25rem;padding:${px(spacing[3])} ${px(spacing[4])};border:1.5px solid var(--lineStrong);border-radius:${radii.md}px;background:var(--surface);color:var(--ink);text-align:center;text-decoration:none;font-weight:600}
li:first-child a.call{background:var(--primary);border-color:var(--primary);color:var(--onPrimary)}
a.call span{display:block;font-size:1.25rem}
a.jump{display:inline-block;min-height:44px;margin-top:${px(spacing[2])};padding:${px(spacing[2])} ${px(spacing[3])};border:1.5px solid currentColor;border-radius:${radii.md}px;color:inherit;font-weight:700}
a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
footer{color:var(--inkMuted);font-size:.875rem}
nav{display:flex;flex-wrap:wrap;gap:${px(spacing[2])}}
nav a,nav strong{display:inline-block;min-height:2.75rem;padding:${px(spacing[2])} ${px(spacing[3])};color:var(--ink)}
@media print{:root{${vars(colors.light)}}body{background:var(--surface)}header{background:var(--surface);color:var(--ink);border:2px solid var(--ink)}section{border:1px solid var(--lineStrong)}li{break-inside:avoid}h2{break-after:avoid}li:first-child a.call,a.call{background:var(--surface);color:var(--ink);border-color:var(--lineStrong)}nav,a.jump{display:none}}
`;

function layout(locale: PageLocale, nonce: string, title: string, body: string): string {
  const language = resources[locale].emergency.page.language;
  const switcher = LOCALES.map((other) =>
    other === locale
      ? `<strong lang="${other}" aria-current="true">${NAMES[other]}</strong>`
      : `<a href="?lang=${other}" lang="${other}" hreflang="${other}" rel="nofollow">${NAMES[other]}</a>`,
  ).join('');
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="format-detection" content="telephone=no">
<title>${text(title)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
${body}
<nav aria-label="${text(language)}">${switcher}</nav>
</main>
</body>
</html>
`;
}

export function noticePage(
  locale: PageLocale,
  nonce: string,
  kind: 'unavailable' | 'busy' | 'error',
): string {
  const { page } = resources[locale].emergency;
  const message = { unavailable: page.unavailableText, busy: page.busyText, error: page.errorText };
  return layout(
    locale,
    nonce,
    page.unavailableTitle,
    `<section><h1>${text(page.unavailableTitle)}</h1><p>${text(message[kind])}</p></section>`,
  );
}

export function cardPage(
  locale: PageLocale,
  nonce: string,
  card: PublicEmergencyCard,
  timeZone: string,
): string {
  const { emergency, health } = resources[locale];
  const { page } = emergency;
  const section = (title: string, body: string, attributes = '') =>
    `<section${attributes}><h2>${text(title)}</h2>${body}</section>`;
  const list = <T>(items: T[], empty: string, item: (value: T) => string) =>
    items.length
      ? `<ul>${items.map((value) => `<li>${item(value)}</li>`).join('')}</ul>`
      : `<p>${text(empty)}</p>`;
  const line = (label: string, value: string | null) =>
    value ? `<p>${text(label)}: ${typed(value)}</p>` : '';

  const allergies = list(
    card.allergies,
    emergency.noAllergies,
    (a) =>
      `<span class="name">${typed(a.allergen)}</span>` +
      line(health.allergies.reaction, a.reaction) +
      line(`${health.fromParent}, ${health.allergies.action.toLocaleLowerCase(locale)}`, a.action),
  );
  const medications = list(
    card.medications,
    health.medications.empty,
    (m) => `<span class="name">${typed(m.name)}</span>${line(health.medications.dosage, m.dosage)}`,
  );
  const blood = card.bloodGroup ? bloodGroup(locale, card.bloodGroup) : page.notSpecified;
  const contacts = list(card.contacts, page.noContacts, (contact) => {
    const label = `${text(emergency.relation[contact.relationKey])} · ${typed(contact.name)}`;
    const number = `<span><bdi dir="ltr">${text(contact.phone)}</bdi></span>`;
    const href = telHref(contact.phone);
    return href
      ? `<a class="call" href="${text(href)}">${text(page.call)}: ${label}${number}</a>`
      : `${label}${number}`;
  });
  const until = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(new Date(card.expiresAt));

  // In a long card the people to call are far below the fold.
  const jump = card.contacts.length
    ? `<a class="jump" href="#contacts">${text(emergency.contacts)}</a>`
    : '';

  return layout(
    locale,
    nonce,
    fill(page.title, 'name', card.firstName),
    [
      `<header><p class="over">${text(page.overline)}</p><h1>${typed(card.firstName)}</h1>${jump}</header>`,
      section(emergency.allergies, allergies, ' class="allergies"'),
      section(emergency.bloodGroup, `<p class="big">${text(blood)}</p>`),
      section(emergency.medications, medications),
      section(emergency.contacts, contacts, ' id="contacts"'),
      `<footer><p>${text(page.source)}</p><p>${text(fill(page.validUntil, 'date', until))}</p></footer>`,
    ].join('\n'),
  );
}
