export const health = {
  allergies: {
    title: 'Allergies',
    add: 'Add allergy',
    allergen: 'Allergic to',
    reaction: 'Reaction',
    action: 'What to do',
    empty: 'No allergies recorded.',
  },
  medications: {
    title: 'Regular medications',
    add: 'Add medication',
    name: 'Name',
    dosage: 'Dosage as noted by a parent',
    note: 'Note',
    empty: 'No medications recorded.',
  },
  conditions: {
    title: 'Ongoing conditions',
    add: 'Add entry',
    text: 'Describe in your own words',
    empty: 'No entries.',
  },
  fromParent: 'As noted by a parent',
  updatedOn: 'Updated {{date}}',
} as const;
