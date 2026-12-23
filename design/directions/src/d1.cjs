// Direction 1 "Passport": booklet covers, data pages, stamps. Copy: Ukrainian.
const { icon, qr, art } = require('./lib.cjs');

const LONG = 'Олександра-Вероніка Ґринчишина';

const tabbar = (on) => `<nav class="tabbar">${[['house', 'Родина'], ['book-open', 'Паспорти'], ['calendar', 'Події'], ['settings', 'Ще']]
  .map(([i, l], n) => `<div class="tab ${n === on ? 'on' : ''}"><span>${icon(i, 22)}</span>${l}</div>`).join('')}</nav>`;
const top = (title, sub = '', right = '') => `<header class="top"><div class="tap back">${icon('chevron-left', 24)}</div><div class="col grow">${sub ? `<div class="t-meta muted up">${sub}</div>` : ''}<h1 class="t-title">${title}</h1></div>${right}</header>`;
const field = (label, value, i) => `<label class="field"><span class="t-label">${label}</span><span class="input"><span class="grow">${value}</span>${i ? icon(i, 20, 'muted') : ''}</span></label>`;
const listRow = (i, title, sub, tone = '', end = icon('chevron-right', 20, 'muted')) => `<div class="lrow"><span class="ico ${tone}">${icon(i, 20)}</span><div class="col grow"><b class="t-body-strong">${title}</b>${sub ? `<span class="t-caption muted">${sub}</span>` : ''}</div>${end}</div>`;
const stamp = (name, date, tilt, tone = '') => `<div class="stamp ${tone}" style="transform:rotate(${tilt}deg)"><div><span class="t-meta">ЗРОБЛЕНО</span><b>${name}</b><em>${date}</em></div></div>`;
const booklet = (tone, picture, name, age, chip) => `<article class="booklet ${tone}"><div class="spine"></div><div class="face">
  <div class="row between"><span class="t-meta up">Паспорт дитини</span>${icon('chevron-right', 20)}</div>
  <div class="row"><div class="window">${art(picture)}</div><div class="col grow"><h2 class="t-heading">${name}</h2><span class="t-label">${age}</span></div></div>
  <div class="perf"></div>
  <div class="row chipline">${chip}</div></div></article>`;

const phone = {};

phone.onboarding = () => `<div class="screen">
  <div class="row between"><div class="tap back">${icon('chevron-left', 24)}</div><span class="t-label muted">Крок 2 з 4</span><span class="tap"></span></div>
  <div class="steps"><i class="on"></i><i class="on"></i><i></i><i></i></div>
  <h1 class="t-display">Перший паспорт</h1>
  <div class="row"><div class="window add">${icon('camera', 24)}</div><div class="col grow"><b class="t-body-strong">Фото дитини</b><span class="t-caption muted">Необовʼязково, можна додати пізніше</span></div></div>
  ${field('Імʼя та прізвище', LONG)}
  ${field('Дата народження', '12 квітня 2020', 'calendar')}
  <div class="field"><span class="t-label">Календар щеплень</span><div class="seg"><span class="on">Україна</span><span>Польща</span></div></div>
  ${field('Група крові (необовʼязково)', '<span class="muted">Не вказано</span>', 'chevron-right')}
  <div class="consent"><span class="box"></span><div class="col grow"><span class="t-label">Даю згоду на зберігання медичних даних дитини</span><span class="t-caption muted">Без згоди алергії та щеплення не зберігаються. Відкликати можна в налаштуваннях.</span></div></div>
  <div class="grow"></div>
  <div class="btn primary">Далі</div></div>`;

phone.home = () => `<div class="screen">
  <header class="row between"><div class="col"><span class="t-meta muted up">Вівторок, 23 грудня</span><h1 class="t-title">Родина Ґринчишиних</h1></div><div class="tap round">${icon('bell', 22)}</div></header>
  ${booklet('teal', 'hills', LONG, '6 років', `<span class="badge warn">${icon('triangle-alert', 14)}Алергія: арахіс</span><span class="badge on-cover">Щеплення 14 січня</span>`)}
  ${booklet('berry', 'boat', 'Марко Ґринчишин', '2 роки', '<span class="badge on-cover">Візит 21 січня</span>')}
  <div class="section"><h3 class="t-heading">Найближче</h3><span class="link">Усі події</span></div>
  <div class="ticket"><div class="date"><b>14</b><span>січ</span></div><div class="col grow"><b class="t-body-strong">Щеплення КПК, 2-га доза</b><span class="t-caption muted">За календарем МОЗ заплановано — уточніть у лікаря</span></div></div>
  <div class="ticket"><div class="date"><b>21</b><span>січ</span></div><div class="col grow"><b class="t-body-strong">Педіатр, Марко</b><span class="t-caption muted">10:30 · Ірина Яківна Мельник</span></div></div>
  </div>${tabbar(0)}`;

phone.child = () => `<div class="screen">
  <header class="row between"><div class="tap back">${icon('chevron-left', 24)}</div><span class="t-meta muted up">Паспорт дитини</span><div class="tap">${icon('pencil', 20)}</div></header>
  <article class="datapage">
    <div class="band row"><div class="window big">${art('hills')}</div><h1 class="t-title grow">Олександра-Вероніка<br>Ґринчишина</h1></div>
    <div class="fields">
      <div><span class="t-meta muted up">Народилась</span><b>12.04.2020</b></div>
      <div><span class="t-meta muted up">Вік</span><b>6 років</b></div>
      <div><span class="t-meta muted up">Група крові</span><b>A (II) Rh+</b></div>
      <div><span class="t-meta muted up">Календар</span><b>Україна</b></div>
    </div>
  </article>
  <div class="btn sos">${icon('shield-alert', 22)}Екстрена картка</div>
  <div class="list">
    ${listRow('triangle-alert', 'Алергії та особливості', 'Арахіс · пилок берези', 'warn')}
    ${listRow('syringe', 'Щеплення', 'Заплановано на 14 січня')}
    ${listRow('stethoscope', 'Лікарі та візити', '3 лікарі · останній візит 4 грудня')}
    ${listRow('file-text', 'Документи', '7 файлів')}
    ${listRow('ruler', 'Розміри та подарунки', 'Одяг 122 · взуття 31')}
  </div></div>${tabbar(1)}`;

phone.vaccinations = () => `<div class="screen">
  ${top('Щеплення', 'Олександра-Вероніка')}
  <span class="t-caption muted">Календар: МОЗ України. Джерело та версію вказано в профілі дитини.</span>
  <div class="plan"><span class="t-meta up">Заплановано · 14 січня 2027</span><p class="t-body">За календарем МОЗ заплановано <b>КПК, 2-гу дозу</b> — уточніть у лікаря.</p>
    <div class="row"><div class="btn primary grow">Позначити зробленим</div><div class="btn secondary sq" aria-label="Нагадування">${icon('bell', 20)}</div></div></div>
  <div class="section"><h3 class="t-heading">Зроблені</h3><span class="t-caption muted">6 позначок</span></div>
  <div class="visa">
    ${stamp('АДП, ревакцинація', '03.09.2026', -4)}
    ${stamp('Поліомієліт', '03.09.2026', 3, 'berry')}
    ${stamp('КПК, 1-ша доза', '20.04.2021', 2, 'berry')}
    ${stamp('АКДП, 4-та доза', '18.10.2021', -3)}
    ${stamp('Грип (поза календарем)', '10.11.2025', -2)}
    ${stamp('Гепатит B, 3-тя доза', '15.10.2020', 4, 'berry')}
  </div>
  <div class="btn secondary">${icon('plus', 20)}Додати щеплення</div>
  <p class="t-caption muted">Застосунок зберігає ваші позначки й не замінює лікаря.</p></div>`;

phone.document = () => `<div class="screen">
  ${top('Перевірте чернетку', 'Довідка після візиту')}
  <div class="scan"><div class="paper"><b></b><i></i><i></i><i style="width:60%"></i><i></i><i style="width:75%"></i></div><div class="col grow"><b class="t-body-strong">dovidka-04-12.jpg</b><span class="t-caption muted">Файл уже збережено в документах</span><span class="link">Переглянути</span></div></div>
  <div class="notice">${icon('info', 20)}<span class="t-label">Поля прочитано з фото. Порівняйте з оригіналом: без вашого підтвердження вони не збережуться.</span></div>
  ${field('Дата візиту', '04.12.2026', 'pencil')}
  ${field('Лікар', 'Мельник Ірина Яківна, педіатр', 'pencil')}
  <label class="field"><span class="t-label">Призначення (як у довідці)</span><span class="input area">Вітамін D, 1 раз на день. Контрольний огляд через 6 тижнів.</span></label>
  ${field('Наступний візит', '15.01.2027', 'calendar')}
  <div class="grow"></div>
  <div class="btn primary">Підтвердити і зберегти</div>
  <div class="btn ghost">Залишити тільки файл</div></div>`;

phone.emergency = () => `<div class="screen">
  ${top('Екстрена картка', 'Олександра-Вероніка')}
  <div class="qrcard"><div class="head row"><span class="grow">${icon('shield-alert', 20)}</span><span class="t-meta up">Покажіть цей код</span></div>
    <div class="qr">${qr()}</div>
    <div class="perf"></div>
    <div class="row between pad"><div class="col"><span class="t-meta muted up">Діє до</span><b class="t-body-strong">22 січня 2027</b></div><div class="col r"><span class="t-meta muted up">Переглядів</span><b class="t-body-strong">3</b></div></div></div>
  <div class="field"><span class="t-label">Термін дії посилання</span><div class="seg"><span>24 години</span><span class="on">30 днів</span><span>1 рік</span></div></div>
  <div class="row"><div class="btn primary grow">${icon('share-2', 20)}Поділитися</div><div class="btn danger grow">Відкликати</div></div>
  <div class="list">
    ${listRow('triangle-alert', 'Арахіс', 'Висип, набряк губ. Мама: дати антигістамінний, дзвонити 103', 'warn', '')}
    ${listRow('pill', 'Постійні ліки', 'Вітамін D', '', '')}
    ${listRow('phone', 'Мама · Оксана', '+380 00 000 00 01', '', '')}
  </div>
  <span class="t-caption muted row">${icon('wifi-off', 16)}Доступна без інтернету</span></div>`;

phone.public = () => `<div class="urlbar">${icon('lock', 14)}passport.example/e/…</div><div class="screen public">
  <div class="sosband"><span class="t-meta up">Екстрена інформація про дитину</span><h1 class="t-display">Олександра-Вероніка</h1></div>
  <div class="alert"><span class="t-meta up row">${icon('triangle-alert', 16)}Алергії</span><b class="t-title">Арахіс</b><span class="t-body">Висип, набряк губ. Зі слів мами: дати антигістамінний і дзвонити 103.</span><b class="t-heading">Пилок берези</b><span class="t-body">Нежить, сльозяться очі.</span></div>
  <div class="fields two"><div><span class="t-meta muted up">Група крові</span><b>A (II) Rh+</b></div><div><span class="t-meta muted up">Постійні ліки</span><b>Вітамін D</b></div></div>
  <div class="btn primary call">${icon('phone', 20)}Подзвонити мамі · Оксана</div>
  <div class="btn secondary call">${icon('phone', 20)}Подзвонити татові · Андрій</div>
  <div class="grow"></div>
  <p class="t-caption muted">Ці дані внесла родина. Це не медичний висновок.</p></div>`;

const vis = (name, sub, yes) => `<div class="vis ${yes ? '' : 'no'}">${icon(yes ? 'eye' : 'eye-off', 20)}<span class="grow">${name}${sub ? `<small>${sub}</small>` : ''}</span></div>`;
phone.invite = () => `<div class="screen">
  ${top('Запросити бабусю')}
  ${field('Як її підписати', 'Бабуся Ніна')}
  <div class="seg"><span class="on">Родич</span><span>Другий з батьків</span><span>Няня</span></div>
  <h3 class="t-heading">Що побачить бабуся Ніна</h3>
  <div class="vislist">${vis('Алергії', '', true)}${vis('Розміри', '', true)}${vis('Подарунки', 'може бронювати', true)}${vis('Екстрені контакти', '', true)}</div>
  <h3 class="t-heading">Не побачить</h3>
  <div class="vislist off">${vis('Ліки', '', false)}${vis('Лікарі та візити', '', false)}${vis('Документи', '', false)}${vis('Нотатки', '', false)}</div>
  <div class="grow"></div>
  <span class="t-caption muted">Доступ можна відкликати будь-коли однією дією.</span>
  <div class="btn primary">${icon('link', 20)}Створити посилання-запрошення</div>
  <div class="btn ghost">Показати код замість посилання</div></div>`;

phone.android = () => `<div class="screen">
  ${top('Розміри й подарунки')}
  <div class="grow"></div>
  <div class="closed"><div class="spine"></div><div class="face">${icon('gift', 40)}<div class="perf"></div><h2 class="t-title">Доступно в тарифі «Родина»</h2>
    <p class="t-body">Тут зберігаються розміри одягу та взуття і список подарунків для рідних.</p></div></div>
  <p class="t-label muted center">Екстрена картка та вивантаження ваших даних працюють завжди.</p>
  <div class="grow"></div>
  <div class="btn secondary">Повернутися</div></div>`;

const nav = () => `<header class="wnav wrap"><b class="logo"><i></i>Kid Passport</b><nav><span>Хто що бачить</span><span>Тарифи</span><span>Увійти</span></nav></header>`;
const yes = `<span class="y">${icon('check', 20)}<i>так</i></span>`;
const no = '<span class="n">—</span>';

const landing = () => `<div class="web">${nav()}
  <section class="hero wrap"><div class="copy"><span class="t-meta up stamp-label">Для всієї родини, від народження до 18 років</span>
    <h1>Усе важливе про дитину — в&nbsp;одному паспорті</h1>
    <p>Щеплення, алергії, лікарі, документи й розміри. Тато та бабуся бачать саме те, що ви дозволили.</p>
    <div class="row ctas"><div class="btn primary">Оформити тариф «Родина»</div><div class="btn ghost">Тарифи ${icon('arrow-right', 18)}</div></div></div>
    <div class="spread">
      <div class="pg left"><span class="t-meta up muted">Паспорт дитини</span><div class="row"><div class="window big">${art('hills')}</div><h3 class="t-heading">Олександра-Вероніка Ґринчишина</h3></div>
        <div class="fields"><div><span class="t-meta muted up">Народилась</span><b>12.04.2020</b></div><div><span class="t-meta muted up">Група крові</span><b>A (II) Rh+</b></div></div>
        <div class="alert"><span class="t-meta up">Алергії</span><b class="t-heading">Арахіс, пилок берези</b></div></div>
      <div class="pg right"><span class="t-meta up muted">Щеплення</span><div class="visa">${stamp('КПК, 1-ша доза', '20.04.2021', -5)}${stamp('Поліомієліт', '03.09.2026', 4, 'berry')}${stamp('АКДП, 4-та доза', '18.10.2021', 3, 'berry')}${stamp('Гепатит B', '15.10.2020', -3)}</div></div>
    </div></section>
  <section class="who"><div class="wrap split"><div><h2>Кожен бачить своє</h2><p class="muted">Запрошуючи людину, ви одразу бачите, що їй відкрито. Доступ няні має дату завершення.</p></div>
    <table><thead><tr><th></th><th>Батьки</th><th>Родичі</th><th>Няня</th></tr></thead><tbody>
    ${[['Екстрені контакти', yes, yes, yes], ['Алергії', yes, yes, yes], ['Ліки', yes, no, yes], ['Гуртки та розклад', yes, no, yes], ['Розміри й подарунки', yes, yes, no], ['Лікарі та візити', yes, no, no], ['Документи й нотатки', yes, no, no]]
    .map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="price wrap"><h2>Два тарифи</h2><div class="plans">
    <div class="pl"><h3 class="t-title">Безкоштовно</h3><b class="sum">$0</b><ul><li>1 дитина та двоє батьків</li><li>Щеплення з нагадуваннями, алергії, візити</li><li>Екстрена картка з QR</li><li>До 10 документів і вивантаження ZIP</li></ul></div>
    <div class="pl fam"><h3 class="t-title">«Родина»</h3><b class="sum">$29 <small>на рік або $3.99 на місяць</small></b><ul><li>Усі діти, родичі та няня з ролями</li><li>Документи до 5 ГБ і чернетки з довідок</li><li>Розміри та подарунки</li><li>PDF-зведення по дитині</li></ul><div class="btn primary">Оформити</div></div></div></section>
  <footer><div class="wrap row between"><span>Kid Passport зберігає й показує ваші дані. Він не замінює лікаря.</span><span>Конфіденційність · Умови</span></div></footer></div>`;

const checkout = () => `<div class="web">${nav()}
  <main class="wrap checkout">
    <div class="closed fam"><div class="spine"></div><div class="face"><span class="t-meta up">Тариф для родини</span><h2 class="t-display">«Родина»</h2><div class="perf"></div>
      <ul><li>Усі діти, родичі та няня з ролями</li><li>Документи до 5 ГБ і чернетки з довідок</li><li>Розміри, подарунки, PDF-зведення</li></ul>
      <p class="t-label">Після закінчення підписки нічого не видаляється. Екстрена картка й вивантаження працюють завжди.</p></div></div>
    <div class="form"><h1 class="t-display">Оформлення підписки</h1>
      <div class="opt on"><i></i><div class="col grow"><b>Щороку</b><span class="t-caption muted">на $18.88 менше, ніж 12 місяців окремо</span></div><b>$29</b></div>
      <div class="opt"><i></i><div class="col grow"><b>Щомісяця</b><span class="t-caption muted">скасувати можна в кабінеті</span></div><b>$3.99</b></div>
      ${field('E-mail вашого акаунта', 'oksana@example.com')}
      <div class="row between total"><span>До сплати сьогодні</span><b class="t-title">$29.00</b></div>
      <div class="btn primary">Перейти до оплати</div>
      <p class="t-caption muted">Картку ви вводите на сторінці платіжного провайдера. Підписка поновлюється щороку, доки ви її не скасуєте.</p></div></main></div>`;

const cell = (label, html) => `<div class="cell"><span class="t-caption muted">${label}</span>${html}</div>`;
const components = () => `<div class="board">
  <h2 class="t-title">Button</h2><div class="g4">${cell('primary', '<div class="btn primary">Зберегти</div>')}${cell('pressed', '<div class="btn primary pressed">Зберегти</div>')}${cell('disabled', '<div class="btn disabled">Зберегти</div>')}${cell('loading', '<div class="btn primary">Зберігаємо…</div>')}
    ${cell('secondary', '<div class="btn secondary">Скасувати</div>')}${cell('ghost', '<div class="btn ghost">Пізніше</div>')}${cell('danger', '<div class="btn danger">Відкликати</div>')}${cell('focus', '<div class="btn secondary focus">Скасувати</div>')}</div>
  <h2 class="t-title">Field</h2><div class="g4">${cell('empty', field('Клініка', '<span class="muted">Назва клініки</span>'))}${cell('focused', `<div class="focused">${field('Клініка', 'Сімейна амбулаторія')}</div>`)}${cell('error', `<div class="error">${field('Дата народження', '31.02.2020')}<span class="t-caption msg">Такої дати немає</span></div>`)}${cell('disabled', `<div class="dis">${field('E-mail', 'oksana@example.com')}</div>`)}</div>
  <h2 class="t-title">Badge / status</h2><div class="row wrapx"><span class="badge warn">${icon('triangle-alert', 14)}Алергія: арахіс</span><span class="badge info">Заплановано</span><span class="badge ok">${icon('check', 14)}Зроблено</span><span class="badge bad">Доступ завершено</span><span class="badge off">Лише читання</span></div>
  <div class="g2"><div class="col gap"><h2 class="t-title">Toast</h2><div class="toast">${icon('check', 20)}<span class="grow">Щеплення позначено</span><b>Скасувати</b></div><div class="toast err">${icon('wifi-off', 20)}<span class="grow">Немає звʼязку. Зміни не збережено</span><b>Ще раз</b></div>
    <h2 class="t-title">Section header</h2><div class="section"><h3 class="t-heading">Найближче</h3><span class="link">Усі події</span></div>
    <h2 class="t-title">List row</h2><div class="list">${listRow('file-text', 'Свідоцтво про народження', 'Додано 4 грудня')}<div class="pressed">${listRow('file-text', 'Поліс', 'pressed')}</div>${listRow('lock', 'Медичні розділи', 'Приховано для вашої ролі', '', '')}</div></div>
  <div class="col gap"><h2 class="t-title">Empty state</h2><div class="emptystate">${icon('file-text', 36)}<b class="t-heading">Ще немає документів</b><p class="t-label muted">Додайте фото свідоцтва чи довідки, щоб вони були під рукою.</p><div class="btn primary">Додати документ</div></div>
    <h2 class="t-title">Sheet</h2><div class="scrim"><div class="sheet"><i class="grab"></i><h3 class="t-heading">Відкликати посилання?</h3><p class="t-label muted">QR-код перестане відкривати картку.</p><div class="btn danger">Відкликати</div><div class="btn ghost">Залишити</div></div></div></div></div></div>`;

module.exports = { n: 1, lang: 'uk', phone, web: { landing, checkout, components } };
