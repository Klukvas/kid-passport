export const reminders = {
  title: 'Reminders',
  push: {
    title: 'Reminder',
    body: 'Something is coming up. Open the app to see it.',
  },
  kinds: {
    VISIT: 'Visits',
    VACCINATION: 'Vaccinations',
    CHECKUP: 'Check-ups',
  },
  leadDays: 'Days before a visit',
  calendarHint:
    'Vaccinations and check-ups are reminded when the period starts and again before it ends.',
} as const;
