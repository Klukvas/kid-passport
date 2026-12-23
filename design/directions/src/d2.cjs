// Direction 2 "Family album": prints with photo corners, captions, table of contents. Copy: Polish.
const { icon, qr, art } = require('./lib.cjs');

const LONG = 'Aleksandra Weronika Źródłowska';

const print = (picture, caption = '', cls = '') => `<figure class="print ${cls}"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><div class="img">${art(picture)}</div>${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
const tabbar = (on) => `<nav class="tabbar">${['Album', 'Dzieci', 'Kalendarz', 'Rodzina'].map((l, n) => `<span class="${n === on ? 'on' : ''}">${icon(['book-open', 'user', 'calendar', 'users'][n], 22)}${l}</span>`).join('')}</nav>`;
const top = (title, sub = '') => `<header class="top"><div class="tap back">${icon('arrow-right', 24, 'flip')}</div><h1 class="t-title">${title}</h1>${sub ? `<p class="t-caption muted">${sub}</p>` : ''}</header>`;
const line = (label, value, i) => `<label class="line"><span class="t-meta muted">${label}</span><span class="v"><span class="grow">${value}</span>${i ? icon(i, 20, 'muted') : ''}</span></label>`;
const toc = (title, value) => `<div class="toc"><span class="k">${title}</span><i></i><span class="val">${value}</span></div>`;
const entry = (when, title, sub) => `<div class="entry"><div class="when">${when}</div><div class="col grow"><b class="t-body-strong">${title}</b><span class="t-caption muted">${sub}</span></div></div>`;
const node = (title, sub, done = true) => `<div class="node ${done ? 'done' : 'next'}"><span class="dot">${done ? icon('check', 14) : ''}</span><div class="col"><b class="t-body-strong">${title}</b><span class="t-caption muted">${sub}</span></div></div>`;

const phone = {};

phone.onboarding = () => `<div class="screen center">
  <p class="t-meta muted">Strona 2 z 4</p>
  <h1 class="t-display">Pierwsza strona<br>albumu</h1>
  ${print('kite', 'Dodaj zdjęcie', 'hero tilt-l')}
  ${line('Imię i nazwisko', LONG)}
  ${line('Data urodzenia', '3 maja 2020', 'calendar')}
  <div class="line"><span class="t-meta muted">Kalendarz szczepień</span><div class="choice"><span class="on">${icon('check', 16)}Polska</span><span>Ukraina</span></div></div>
  <div class="consent"><span class="box"></span><span class="t-caption">Wyrażam zgodę na przechowywanie danych o zdrowiu dziecka. Bez niej alergie i szczepienia nie zostaną zapisane.</span></div>
  <div class="btn primary">Przewróć stronę ${icon('arrow-right', 20)}</div></div>`;

phone.home = () => `<div class="screen">
  <header class="row between"><div><h1 class="t-display">Źródłowscy</h1><p class="t-caption muted">środa, 23 grudnia</p></div><div class="tap">${icon('bell', 24)}</div></header>
  <div class="collage">${print('hills', 'Aleksandra Weronika<br>6 lat', 'a tilt-l')}${print('boat', 'Franek<br>2 lata', 'b tilt-r')}</div>
  <div class="allergy">${icon('triangle-alert', 20)}<span><b>Aleksandra: alergia na orzeszki ziemne</b></span></div>
  <h2 class="t-heading rule">Przed nami</h2>
  ${entry('<b>14</b>sty', 'Szczepienie MMR, 2. dawka', 'Według kalendarza szczepień zaplanowano. Potwierdź u lekarza.')}
  ${entry('<b>21</b>sty', 'Franek u pediatry', '10:30 · dr Katarzyna Wiśniewska')}
  ${entry('<b>2</b>lut', 'Basen', 'poniedziałek, 17:00')}
  </div>${tabbar(0)}`;

phone.child = () => `<div class="screen">
  <header class="row between"><div class="tap back">${icon('arrow-right', 24, 'flip')}</div><div class="tap">${icon('pencil', 20)}</div></header>
  ${print('hills', '', 'wide')}
  <div class="center"><h1 class="t-title">${LONG}</h1><p class="t-caption muted">6 lat · urodzona 3 maja 2020 · grupa A Rh+</p></div>
  <div class="btn sos">${icon('shield-alert', 20)}Karta ratunkowa</div>
  <h2 class="t-heading rule">Spis treści</h2>
  <div>${toc('Alergie', 'orzeszki, brzoza')}${toc('Szczepienia', '14 stycznia')}${toc('Lekarze i wizyty', '3 lekarzy')}${toc('Dokumenty', '7')}${toc('Rozmiary', '122 · 31')}${toc('Prezenty', '4 pomysły')}${toc('Zajęcia', 'basen')}</div>
  </div>${tabbar(1)}`;

phone.vaccinations = () => `<div class="screen">
  ${top('Szczepienia', 'Aleksandra · Program Szczepień Ochronnych (Polska)')}
  <div class="timeline">
    <div class="age">6 lat</div>
    <div class="node next"><span class="dot"></span><div class="card"><span class="t-meta">14 stycznia 2027</span><p class="t-body">Według kalendarza zaplanowano <b>MMR, 2. dawkę</b>. Potwierdź u lekarza.</p><div class="btn primary">Oznacz jako wykonane</div></div></div>
    ${node('DTaP, dawka przypominająca', 'wykonano 9 czerwca 2026')}
    ${node('Polio (IPV)', 'wykonano 9 czerwca 2026')}
    <div class="age">5 lat</div>
    ${node('Grypa (poza kalendarzem)', 'wykonano 12 listopada 2025')}
    <div class="age">1–2 lata</div>
    ${node('MMR, 1. dawka', 'wykonano 18 czerwca 2021 · dokument')}
    ${node('Pneumokoki, 3. dawka', 'wykonano 7 września 2021')}
  </div>
  <div class="btn secondary">${icon('plus', 20)}Dodaj szczepienie</div>
  <p class="t-caption muted">Aplikacja przechowuje Twoje wpisy i nie zastępuje lekarza.</p></div>`;

phone.document = () => `<div class="screen">
  ${top('Sprawdź szkic', 'Zaświadczenie z wizyty')}
  <div class="taped"><i class="tape"></i><div class="sheet"><b></b><i></i><i style="width:80%"></i><i></i><i style="width:55%"></i></div></div>
  <p class="t-caption center muted">Odczytaliśmy te pola ze zdjęcia. Nic nie zapiszemy bez Twojego potwierdzenia.</p>
  ${line('Data wizyty', '4 grudnia 2026', 'pencil')}
  ${line('Lekarz', 'dr Katarzyna Wiśniewska, pediatra', 'pencil')}
  ${line('Zalecenia (jak w dokumencie)', 'Witamina D raz dziennie. Kontrola za 6 tygodni.', 'pencil')}
  ${line('Następna wizyta', '15 stycznia 2027', 'calendar')}
  <div class="grow"></div>
  <div class="btn primary">Potwierdzam i zapisuję</div>
  <div class="btn ghost">Zachowaj sam plik</div></div>`;

phone.emergency = () => `<div class="screen">
  ${top('Karta ratunkowa', 'Aleksandra')}
  <figure class="print qrprint"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><div class="qr">${qr()}</div><figcaption>Ważny do 22 stycznia 2027</figcaption></figure>
  <p class="t-caption muted center">Otwarto 3 razy · działa w telefonie bez internetu</p>
  <div class="choice three"><span>24 godziny</span><span class="on">${icon('check', 16)}30 dni</span><span>1 rok</span></div>
  <div class="row"><div class="btn primary grow">${icon('share-2', 20)}Udostępnij</div><div class="btn danger grow">Unieważnij</div></div>
  <h2 class="t-heading rule">Na karcie</h2>
  <div>${toc('Alergie', 'orzeszki, brzoza')}${toc('Leki', 'witamina D')}${toc('Grupa krwi', 'A Rh+')}${toc('Mama', '+48 000 000 001')}</div></div>`;

phone.public = () => `<div class="urlbar">${icon('lock', 14)}passport.example/e/…</div><div class="screen public">
  <div class="masthead"><p class="t-meta">Karta ratunkowa dziecka</p><h1>Aleksandra</h1></div>
  <section class="red"><p class="t-meta">Alergie</p><h2 class="t-title">Orzeszki ziemne</h2><p>Wysypka, obrzęk ust. Według mamy: podać lek przeciwhistaminowy i dzwonić pod 112.</p><h2 class="t-heading">Pyłek brzozy</h2><p>Katar, łzawienie oczu.</p></section>
  <div>${toc('Grupa krwi', 'A Rh+')}${toc('Leki stałe', 'witamina D')}</div>
  <div class="btn primary">${icon('phone', 20)}Zadzwoń: mama Magda</div>
  <div class="btn secondary">${icon('phone', 20)}Zadzwoń: tata Piotr</div>
  <div class="grow"></div>
  <p class="t-caption muted center">Dane wpisała rodzina. To nie jest opinia medyczna.</p></div>`;

const li = (t, s = '') => `<li>${t}${s ? `<small>${s}</small>` : ''}</li>`;
phone.invite = () => `<div class="screen">
  ${top('Zaproś babcię')}
  ${line('Jak ją podpisać', 'Babcia Halina')}
  <div class="choice three"><span class="on">${icon('check', 16)}Krewna</span><span>Rodzic</span><span>Niania</span></div>
  <div class="spread">
    <section class="sees"><h2 class="t-heading">${icon('eye', 20)}Zobaczy</h2><ul>${li('Rozmiary')}${li('Prezenty', 'może rezerwować')}${li('Alergie')}${li('Kontakty alarmowe')}</ul></section>
    <section class="hidden"><h2 class="t-heading">${icon('eye-off', 20)}Nie zobaczy</h2><ul>${li('Leki')}${li('Lekarze i wizyty')}${li('Dokumenty')}${li('Notatki')}</ul></section>
  </div>
  <p class="t-caption muted center">Dostęp możesz cofnąć w każdej chwili.</p>
  <div class="grow"></div>
  <div class="btn primary">${icon('link', 20)}Wyślij zaproszenie</div>
  <div class="btn ghost">Pokaż kod: 4K7-Q2M</div></div>`;

phone.android = () => `<div class="screen center">
  ${top('Rozmiary i prezenty')}
  <div class="grow"></div>
  <div class="empty"><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>${icon('gift', 44)}<h2 class="t-title">Dostępne w planie „Rodzina”</h2></div>
  <p class="t-body">Tu są rozmiary ubrań i butów oraz lista prezentów dla bliskich.</p>
  <p class="t-caption muted">Karta ratunkowa i eksport danych działają zawsze.</p>
  <div class="grow"></div>
  <div class="btn secondary">Wróć</div></div>`;

const nav = () => `<header class="wnav wrap"><b class="logo">Kid Passport</b><nav><span>Rozdziały</span><span>Cennik</span><span>Zaloguj się</span></nav></header>`;
const chapter = (title, who) => `<div class="toc big"><span class="k">${title}</span><i></i><span class="val">${who}</span></div>`;

const landing = () => `<div class="web">${nav()}
  <section class="hero wrap"><h1>Rodzinny album,<br>w którym nic ważnego <em>nie ginie</em></h1>
    <div class="shelf">${print('hills', 'Aleksandra, 6 lat', 's1 tilt-l')}${print('kite', 'Szczepienia i wizyty', 's2 tilt-r')}${print('boat', 'Franek, 2 lata', 's3 tilt-l')}${print('blocks', 'Dokumenty', 's4 tilt-r')}</div>
    <p>Szczepienia, alergie, lekarze, dokumenty i rozmiary Twoich dzieci w jednym miejscu. Babcia i niania widzą tylko to, na co się zgodzisz.</p>
    <div class="row ctas"><div class="btn primary">Wybierz plan „Rodzina”</div><div class="btn ghost">Cennik</div></div></section>
  <section class="chapters wrap"><div><h2>Co jest w środku</h2><p class="muted">Obok każdego rozdziału: kto poza rodzicami może go otworzyć.</p></div>
    <div>${chapter('Karta ratunkowa', 'niania')}${chapter('Kontakty alarmowe', 'babcia, niania')}${chapter('Alergie', 'babcia, niania')}${chapter('Leki i zajęcia', 'niania')}${chapter('Rozmiary i prezenty', 'babcia')}${chapter('Lekarze i wizyty', 'tylko rodzice')}${chapter('Dokumenty i notatki', 'tylko rodzice')}</div></section>
  <section class="price"><div class="wrap"><h2>Cennik</h2><div class="pages">
    <div><h3 class="t-title">Za darmo</h3><p class="sum">$0</p><p>Jedno dziecko i dwoje rodziców. Szczepienia z przypomnieniami, alergie, wizyty, karta ratunkowa, do 10 dokumentów, eksport ZIP.</p></div>
    <div><h3 class="t-title">Rodzina</h3><p class="sum">$29 <small>rocznie lub $3.99 miesięcznie</small></p><p>Wszystkie dzieci, krewni i niania z rolami, dokumenty do 5 GB, szkice z zaświadczeń, rozmiary i prezenty, zestawienie PDF.</p><div class="btn primary">Wybieram</div></div></div></div></section>
  <footer class="wrap row between"><span>Kid Passport przechowuje i pokazuje Twoje dane. Nie zastępuje lekarza.</span><span>Prywatność · Regulamin</span></footer></div>`;

const checkout = () => `<div class="web">${nav()}
  <main class="wrap checkout center">
    <h1>Plan „Rodzina”</h1><p class="muted">Jedna subskrypcja dla całej rodziny.</p>
    <div class="pick"><div class="opt on">${icon('check', 22)}<b>Rocznie</b><span class="sum">$29</span><small>$18.88 mniej niż 12 miesięcy osobno</small></div><div class="opt"><b>Miesięcznie</b><span class="sum">$3.99</span><small>rezygnacja w panelu konta</small></div></div>
    <div class="pay">${line('E-mail Twojego konta', 'magda@example.com')}
      <div class="toc big"><span class="k">Do zapłaty dziś</span><i></i><span class="val"><b>$29.00</b></span></div>
      <div class="btn primary">Przejdź do płatności</div>
      <p class="t-caption muted">Dane karty podajesz na stronie operatora płatności. Subskrypcja odnawia się co rok, dopóki jej nie anulujesz. Po jej zakończeniu nic nie usuwamy.</p></div></main></div>`;

module.exports = { n: 2, lang: 'pl', phone, web: { landing, checkout } };
