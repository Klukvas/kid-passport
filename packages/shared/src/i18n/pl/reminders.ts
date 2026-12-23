export const reminders = {
  title: 'Przypomnienia',
  push: {
    title: 'Przypomnienie',
    body: 'Zbliża się zaplanowane wydarzenie. Otwórz aplikację.',
  },
  kinds: {
    VISIT: 'Wizyty',
    VACCINATION: 'Szczepienia',
    CHECKUP: 'Bilanse',
  },
  leadDays: 'Ile dni przed wizytą',
  calendarHint:
    'O szczepieniach i bilansach przypominamy na początku okresu i ponownie przed jego końcem.',
  enabled: 'O czym przypominać',
  kindHint: {
    VISIT: 'Zapisane wizyty u lekarza',
    VACCINATION: 'Według kalendarza szczepień',
    CHECKUP: 'Bilanse według kalendarza',
  },
  lead: {
    sameDay: 'W dniu wizyty',
    days_one: '{{count}} dzień wcześniej',
    days_few: '{{count}} dni wcześniej',
    days_many: '{{count}} dni wcześniej',
    days_other: '{{count}} dnia wcześniej',
  },
  time: 'Godzina przypomnień',
  timeZone: 'Strefa czasowa jak w telefonie: {{zone}}',
  none: 'Dla Twojej roli nie ma jeszcze przypomnień',
  noneText: 'Wizyty, szczepienia i bilanse widzą tylko rodzice.',
  promptTitle: 'Przypominać o wydarzeniach?',
  promptText:
    'Wyślemy powiadomienie z wyprzedzeniem. Nie będzie w nim imion dzieci ani danych medycznych.',
  allow: 'Włącz powiadomienia',
  notNow: 'Nie teraz',
  denied:
    'Powiadomienia są wyłączone w ustawieniach telefonu. Bez nich przypomnienia się nie pojawią.',
  openSettings: 'Otwórz ustawienia telefonu',
  on: 'Powiadomienia na tym urządzeniu są włączone.',
} as const;
