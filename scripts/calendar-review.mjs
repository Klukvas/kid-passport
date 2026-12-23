// Writes the calendar data as tables for the medical review. `--check` only compares.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const target = fileURLToPath(new URL('docs/plan/evidence/2/calendar-review.md', root));
const FILES = ['UA-2026-01-01', 'PL-PSO-2026', 'PL-PSO-2027'];

const DISEASES = {
  tuberculosis: 'туберкулёз (БЦЖ)',
  hepatitisB: 'гепатит B',
  rotavirus: 'ротавирус',
  dtp: 'дифтерия, столбняк, коклюш',
  dt: 'дифтерия, столбняк',
  polio: 'полиомиелит',
  hib: 'Hib',
  pneumococcus: 'пневмококк',
  mmr: 'корь, паротит, краснуха',
  hpv: 'ВПЧ',
  combined: 'комбинированная вакцина',
  meningococcus: 'менингококк',
  varicella: 'ветрянка',
  influenza: 'грипп',
  hepatitisA: 'гепатит A',
  tbe: 'клещевой энцефалит',
  pertussis: 'коклюшный компонент',
  covid19: 'COVID-19',
  doctorCheckup: 'осмотр врача',
  dentalCheckup: 'осмотр стоматолога',
  healthReview: 'bilans zdrowia',
};
const UNITS = { days: 'дн.', weeks: 'нед.', months: 'мес.', years: 'лет' };

const age = (value) => {
  const [[unit, count]] = Object.entries(value);
  return `${count} ${UNITS[unit]}`;
};
const windowOf = ({ from, to }) => {
  if (!from) return 'дата не вычисляется';
  return to ? `с ${age(from)} до ${age(to)} (не включая)` : `в ${age(from)}`;
};
const cell = (text) => String(text ?? '—').replaceAll('|', '\\|');

function table(rows, window) {
  const head = [
    '| Пункт | Варианты | Доза | Окно | Источник: раздел, формулировка | Отметка | Причина |',
    '|---|---|---|---|---|---|---|',
  ];
  const lines = rows.map((row) => {
    const dose = row.dose ?? (row.booster ? `ревакцинация ${row.booster}` : null);
    const source = row.quote ? `${row.section}: ${row.quote}` : `${row.section}: возраста нет`;
    const cells = [
      `${row.key} — ${DISEASES[row.disease] ?? row.disease}`,
      row.variants?.join(', ') ?? 'все',
      dose,
      window(row),
      source,
      row.needsConfirmation ? 'нужно подтверждение' : '',
      row.confirmReason ?? '',
    ];
    return `| ${cells.map(cell).join(' | ')} |`;
  });
  return [...head, ...lines].join('\n');
}

function render() {
  const out = [
    '# Календари прививок и осмотров: проверка врачом',
    '',
    'Файл создаётся из `config/calendars/*.json` командой `node scripts/calendar-review.mjs`; руками не править.',
    'Отметка «нужно подтверждение» стоит там, где возраст прочитан из источника с допущением или в нём отсутствует. Проверить врачу нужно все строки, не только отмеченные.',
  ];
  for (const id of FILES) {
    const calendar = JSON.parse(readFileSync(new URL(`config/calendars/${id}.json`, root), 'utf8'));
    const rows = [...calendar.doses, ...calendar.checkups, ...calendar.recommended];
    const marked = rows.filter((row) => row.needsConfirmation).length;
    out.push(
      '',
      `## ${id}`,
      '',
      `Действует с ${calendar.validFrom}${calendar.validTo ? ` по ${calendar.validTo}` : ''}. Отмеченных строк: ${marked} из ${rows.length}.`,
      '',
      ...calendar.sources.map((s) => `- ${s.name} (${s.version}): ${s.url}`),
      '',
      '### Прививки',
      '',
      table(calendar.doses, windowOf),
      '',
      '### Осмотры',
      '',
      table(calendar.checkups, windowOf),
      '',
      '### Рекомендуемые прививки (даты не вычисляются)',
      '',
      table(calendar.recommended, (row) =>
        row.fromAge ? `с ${age(row.fromAge)}` : 'возраст не показывается',
      ),
    );
  }
  return `${out.join('\n')}\n`;
}

const text = render();
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== text) {
    process.stderr.write('calendar-review.md is out of date: node scripts/calendar-review.mjs\n');
    process.exit(1);
  }
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}
