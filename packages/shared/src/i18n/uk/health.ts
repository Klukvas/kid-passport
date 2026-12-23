export const health = {
  allergies: {
    title: 'Алергії',
    add: 'Додати алергію',
    allergen: 'На що',
    reaction: 'Реакція',
    action: 'Що робити',
    empty: 'Алергії не вказані.',
  },
  medications: {
    title: 'Постійні ліки',
    add: 'Додати ліки',
    name: 'Назва',
    dosage: 'Дозування зі слів батьків',
    note: 'Нотатка',
    empty: 'Ліки не вказані.',
  },
  conditions: {
    title: 'Особливості',
    add: 'Додати запис',
    text: 'Опис своїми словами',
    empty: 'Записів немає.',
  },
  fromParent: 'Зі слів батьків',
  updatedOn: 'Оновлено {{date}}',
} as const;
