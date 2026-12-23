export const health = {
  allergies: {
    title: 'Alergie',
    add: 'Dodaj alergię',
    allergen: 'Na co',
    reaction: 'Reakcja',
    action: 'Co robić',
    empty: 'Nie podano alergii.',
  },
  medications: {
    title: 'Leki przyjmowane na stałe',
    add: 'Dodaj lek',
    name: 'Nazwa',
    dosage: 'Dawkowanie według rodzica',
    note: 'Notatka',
    empty: 'Nie podano leków.',
  },
  conditions: {
    title: 'Stałe dolegliwości i cechy',
    add: 'Dodaj wpis',
    text: 'Opis własnymi słowami',
    empty: 'Brak wpisów.',
  },
  fromParent: 'Według słów rodzica',
  updatedOn: 'Zaktualizowano {{date}}',
} as const;
