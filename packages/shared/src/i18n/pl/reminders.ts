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
} as const;
