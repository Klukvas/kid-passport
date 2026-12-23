export const consents = {
  title: 'Згоди',
  healthData: 'Я даю згоду на зберігання даних про здоров’я моєї дитини, які вношу.',
  documents: 'Я даю згоду на завантаження та зберігання документів моєї дитини.',
  documentParsing:
    'Я даю згоду на автоматичне розпізнавання тексту довідок. Обробка відбувається в країнах ЄС.',
  revocable: 'Згоду можна відкликати в налаштуваннях.',
  grantedOn: 'Надано {{date}}',
  withdraw: 'Відкликати згоду',
  withdrawTitle: 'Відкликати згоду?',
  withdrawText: 'Записи, яких стосується ця згода, буде видалено без можливості відновлення.',
  exportFirst: 'Спочатку вивантажити дані',
  withdrawConfirm: 'Відкликати та видалити',
  recordsToDelete_one: 'Буде видалено {{count}} запис.',
  recordsToDelete_few: 'Буде видалено {{count}} записи.',
  recordsToDelete_many: 'Буде видалено {{count}} записів.',
  recordsToDelete_other: 'Буде видалено {{count}} запису.',
} as const;
