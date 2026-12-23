// Renders every direction to PNG. Usage: node design/directions/render.cjs [1 2 3]
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { tokens, css, statusBar, systemBar } = require('./src/lib.cjs');

const SRC = path.join(__dirname, 'src');
const ORDER = ['onboarding', 'home', 'child', 'vaccinations', 'document', 'emergency', 'public', 'invite', 'android'];

function page(dir, t, name, mode, body) {
  const file = path.join(SRC, 'html', `d${dir.n}-${name}.html`);
  const extra = ['base.css', `d${dir.n}.css`].map((f) => `<link rel="stylesheet" href="../${f}">`).join('');
  fs.writeFileSync(file, `<!doctype html><html lang="${dir.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title><style>${css(t, mode)}</style>${extra}</head><body>${body}</body></html>\n`);
  return `file://${file}`;
}

(async () => {
  const wanted = process.argv.slice(2).map(Number);
  fs.mkdirSync(path.join(SRC, 'html'), { recursive: true });
  const browser = await chromium.launch();
  const warnings = [];
  for (const n of wanted.length ? wanted : [1, 2, 3]) {
    const dir = require(`./src/d${n}.cjs`);
    const t = tokens(n);
    const out = path.join(__dirname, `d${n}`);
    fs.mkdirSync(out, { recursive: true });
    const jobs = [];
    ORDER.forEach((name, i) => {
      const platform = name === 'android' ? 'android' : 'ios';
      const inner = dir.phone[name]();
      const chrome = `<div class="phone ${name}">${statusBar(platform)}${inner}${systemBar(platform)}</div>`;
      jobs.push({ name, file: `${String(i + 1).padStart(2, '0')}-${name}`, width: 390, height: 844, mode: 'light', body: chrome });
    });
    jobs.push({ name: 'home-dark', file: '10-home-dark', width: 390, height: 844, mode: 'dark', body: `<div class="phone home">${statusBar()}${dir.phone.home()}${systemBar()}</div>` });
    jobs.push({ name: 'landing', file: '11-landing-1440', width: 1440, height: 900, mode: 'light', body: dir.web.landing() });
    jobs.push({ name: 'landing-390', file: '12-landing-390', width: 390, height: 844, mode: 'light', body: dir.web.landing() });
    jobs.push({ name: 'checkout', file: '13-checkout-1440', width: 1440, height: 900, mode: 'light', body: dir.web.checkout() });
    if (dir.web.components) jobs.push({ name: 'components', file: '14-components', width: 900, height: 700, mode: 'light', body: dir.web.components() });
    for (const job of jobs) {
      const p = await browser.newPage({ viewport: { width: job.width, height: job.height }, deviceScaleFactor: 2 });
      await p.goto(page(dir, t, job.name, job.mode, job.body));
      await p.evaluate(() => document.fonts.ready);
      const report = await p.evaluate(() => {
        const bad = [];
        for (const el of document.querySelectorAll('body *')) {
          if (el.closest('svg')) continue;
          const r = el.getBoundingClientRect();
          if (r.width && (r.right > innerWidth + 1 || r.left < -1)) bad.push(`offscreen ${el.tagName}.${el.className}`);
          const s = getComputedStyle(el);
          if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && el.clientWidth && s.display !== 'inline') bad.push(`overflow ${el.tagName}.${el.className} "${el.textContent.slice(0, 30)}"`);
        }
        return { bad: [...new Set(bad)].slice(0, 8), h: document.documentElement.scrollHeight };
      });
      report.bad.forEach((b) => warnings.push(`d${n}/${job.file}: ${b}`));
      const png = path.join(out, `${job.file}.png`);
      await p.screenshot({ path: png, fullPage: true });
      console.log(`d${n}/${job.file} ${job.width}x${report.h}`);
      await p.close();
    }
    execFileSync('python3', [path.join(__dirname, 'compose.py'), out], { stdio: 'inherit' });
  }
  await browser.close();
  console.log(warnings.length ? `WARNINGS\n${warnings.join('\n')}` : 'layout warnings: none');
})();
