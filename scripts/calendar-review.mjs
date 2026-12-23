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
const NOTES = {
  within_24_hours: 'в течение 24 часов после рождения',
  until_discharge: 'до выписки из роддома',
  three_dose_scheme_only: 'только при схеме из трёх доз',
  during_vaccination_visits: 'во время визитов на прививки',
  not_attending_school_preparation: 'для тех, кто не ходит на подготовку к школе',
  school_stage: 'по школьному этапу',
  depends_on_product: 'зависит от препарата',
  yearly: 'ежегодно',
};
const SEXES = { FEMALE: 'девочки', MALE: 'мальчики' };
const UNITS = { days: 'дн.', weeks: 'нед.', months: 'мес.' };

const age = (value) => {
  const [[unit, count]] = Object.entries(value);
  if (unit !== 'years') return `${count} ${UNITS[unit]}`;
  return `${count} ${count === 1 ? 'год' : count < 5 ? 'года' : 'лет'}`;
};
const windowOf = ({ from, to }) => {
  if (!from) return 'дата не вычисляется';
  return to ? `от ${age(from)} до ${age(to)} (не включая)` : `ровно ${age(from)}`;
};
const noteOf = ({ key, note }) => {
  if (!note) return '';
  if (!NOTES[note]) throw new Error(`${key}: no text for the note "${note}"`);
  return NOTES[note];
};
const reminderOf = (row) => {
  if (!('from' in row) || !row.from || row.remind === false) return 'нет';
  // The second reminder needs a window longer than its lead.
  return row.to && !('days' in row.to) ? 'в начале и за 7 дней до конца' : 'в начале';
};
const cell = (text) => String(text ?? '—').replaceAll('|', '\\|');

function table(rows, window) {
  const head = [
    '| Пункт | Варианты | Пол | Доза | Окно | Примечание | Напоминание | Источник: раздел, формулировка | Что подтвердить | Решение врача |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  const lines = rows.map((row) => {
    const dose = row.dose ?? (row.booster ? `ревакцинация ${row.booster}` : null);
    const source = row.quote ? `${row.section}: ${row.quote}` : `${row.section}: возраста нет`;
    const cells = [
      `${row.key} — ${DISEASES[row.disease] ?? row.disease}`,
      row.variants?.join(', ') ?? 'все',
      row.sex ? SEXES[row.sex] : 'все',
      dose,
      window(row),
      noteOf(row),
      reminderOf(row),
      source,
      row.confirmReason ?? '',
      '',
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
    '',
    '**Как читать**',
    '',
    '- Проверить нужно все строки. Колонка «Что подтвердить» заполнена там, где возраст прочитан с допущением или не перенесён из источника; такие строки считаются отмеченными. Если возраста не называет сам источник, в «Окно» стоит «дата не вычисляется» или «возраст не показывается», и строка не отмечена.',
    '- «От 6 нед. до 2 мес. (не включая)»: первый день — исполнилось 6 недель, последний — день перед двумя месяцами.',
    '- «Ровно 2 мес.»: дата, когда исполнилось 2 месяца. Приложение считает пункт текущим 30 дней и напоминает один раз.',
    '- Если пункт только для одного пола, а пол ребёнка не указан, пункт показывается с пометкой, но напоминание не приходит.',
    '- «Варианты»: base — отдельные вакцины, 5w1 и 6w1 — комбинированные, 6w1-2p1 — 6w1 по схеме 2+1.',
    '- В копии этого файла впишите в «Решение врача» «верно» или исправление.',
    '- Формулировки источника сокращены и местами пересказаны по-русски: дословный текст — по ссылкам.',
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
