// Shared helpers for the direction mockups: tokens -> CSS, icons, QR, device chrome.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const icon = (name, size = 22, cls = '') =>
  fs.readFileSync(path.join(__dirname, 'icons', `${name}.svg`), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/width="24"/, `width="${size}"`)
    .replace(/height="24"/, `height="${size}"`)
    .replace(/class="[^"]*"/, `class="i ${cls}" aria-hidden="true"`);
const qr = () => fs.readFileSync(path.join(__dirname, 'qr.svg'), 'utf8');

const tokens = (n) => JSON.parse(fs.readFileSync(path.join(root, 'tokens', `direction-${n}.json`), 'utf8'));
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const FILES = {
  Onest: ['onest/Onest_400Regular:400', 'onest/Onest_500Medium:500', 'onest/Onest_600SemiBold:600', 'onest/Onest_700Bold:700', 'onest/Onest_800ExtraBold:800'],
  Literata: ['literata/Literata_400Regular:400', 'literata/Literata_400Regular_Italic:400:italic', 'literata/Literata_500Medium:500', 'literata/Literata_600SemiBold:600'],
  'Nunito Sans': ['nunito-sans/NunitoSans_400Regular:400', 'nunito-sans/NunitoSans_600SemiBold:600', 'nunito-sans/NunitoSans_700Bold:700'],
  'IBM Plex Sans': ['ibm-plex-sans/IBMPlexSans_400Regular:400', 'ibm-plex-sans/IBMPlexSans_500Medium:500', 'ibm-plex-sans/IBMPlexSans_600SemiBold:600', 'ibm-plex-sans/IBMPlexSans_700Bold:700'],
  'IBM Plex Mono': ['ibm-plex-mono/IBMPlexMono_400Regular:400', 'ibm-plex-mono/IBMPlexMono_500Medium:500'],
};

function css(t, mode) {
  const faces = [...new Set(Object.values(t.fonts))].flatMap((fam) => FILES[fam].map((spec) => {
    const [file, weight, style = 'normal'] = spec.split(':');
    return `@font-face{font-family:'${fam}';src:url('../../../fonts/${file}.ttf');font-weight:${weight};font-style:${style}}`;
  }));
  const vars = [
    ...Object.entries(t.color[mode]).map(([k, v]) => `--${kebab(k)}:${v}`),
    ...Object.entries(t.radii).map(([k, v]) => `--r-${k}:${v}px`),
    ...Object.entries(t.elevation).map(([k, v]) => `--shadow-${k}:${v.shadow}`),
    `--font-display:'${t.fonts.display}'`, `--font-body:'${t.fonts.body}'`, `--font-meta:'${t.fonts.meta}'`,
  ];
  const type = Object.entries(t.typography).map(([k, v]) =>
    `.t-${kebab(k)}{font-family:'${v.family}';font-size:${v.size}px;line-height:${v.lineHeight}px;font-weight:${v.weight};letter-spacing:${v.letterSpacing}px}`);
  return `${faces.join('\n')}\n:root{${vars.join(';')}}\n${type.join('\n')}`;
}

const statusBar = (platform = 'ios') => `<div class="status ${platform}"><b>9:41</b><span>
<svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx=".6"/><rect x="4.5" y="5" width="3" height="6" rx=".6"/><rect x="9" y="2.5" width="3" height="8.500" rx=".6"/><rect x="13.500" y="0" width="3" height="11" rx=".6"/></svg>
<svg width="25" height="12" viewBox="0 0 25 12" fill="none" stroke="currentColor"><rect x=".5" y=".5" width="21" height="11" rx="3"/><rect x="2.500" y="2.500" width="15" height="7" rx="1.5" fill="currentColor"/><path d="M23.500 4v4" stroke-width="2"/></svg></span></div>`;

const systemBar = (platform) => (platform === 'android'
  ? '<div class="sysbar android"><i></i></div>' : '<div class="sysbar"><i></i></div>');

/** A drawn placeholder "photo": abstract landscape, never a face. */
const art = (variant, w = '100%', h = '100%') => {
  const v = {
    hills: '<rect width="100" height="100" fill="#BFD8D4"/><circle cx="70" cy="30" r="13" fill="#F2B13D"/><path d="M0 70Q28 40 58 68T100 62V100H0Z" fill="#4F8A7E"/><path d="M0 84Q40 64 100 86V100H0Z" fill="#1D5A57"/>',
    kite: '<rect width="100" height="100" fill="#E8D8E4"/><path d="M58 14L78 38L58 66L38 38Z" fill="#6C2F5C"/><path d="M58 14V66M38 38H78" stroke="#E8D8E4" stroke-width="1.500"/><path d="M58 66C50 76 66 82 52 94" fill="none" stroke="#2C1F30" stroke-width="1.500"/><circle cx="22" cy="22" r="8" fill="#D89B16"/>',
    boat: '<rect width="100" height="100" fill="#F4DFA8"/><path d="M50 18V62H24Z" fill="#FFFEFE"/><path d="M54 28V62H76Z" fill="#A62B1F"/><path d="M18 66H82L70 78H30Z" fill="#2C1F30"/><path d="M0 80Q12 74 25 80T50 80T75 80T100 80V100H0Z" fill="#33567A"/>',
    blocks: '<rect width="100" height="100" fill="#D5DEF8"/><rect x="18" y="52" width="30" height="30" fill="#2341C4"/><rect x="52" y="52" width="30" height="30" fill="#FFB020"/><path d="M35 50L50 22L65 50Z" fill="#B4400F"/>',
  }[variant];
  return `<svg viewBox="0 0 100 100" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${v}</svg>`;
};

module.exports = { icon, qr, tokens, css, statusBar, systemBar, art };
