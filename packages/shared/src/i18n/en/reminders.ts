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
  enabled: 'What to remind about',
  kindHint: {
    VISIT: 'Doctor visits you have entered',
    VACCINATION: 'By the vaccination calendar',
    CHECKUP: 'Planned check-ups of the calendar',
  },
  lead: {
    sameDay: 'On the day of the visit',
    days_one: '{{count}} day before',
    days_other: '{{count}} days before',
  },
  time: 'Time of reminders',
  timeZone: 'Time zone as on the phone: {{zone}}',
  none: 'There are no reminders for your role yet',
  noneText: 'Only parents see visits, vaccinations and check-ups.',
  promptTitle: 'Remind you about events?',
  promptText:
    'We will send a notification in advance. It will not contain children’s names or medical details.',
  allow: 'Turn on notifications',
  notNow: 'Not now',
  denied:
    'Notifications are turned off in the phone settings. Without them reminders will not appear.',
  openSettings: 'Open phone settings',
  on: 'Notifications are on for this device.',
} as const;
