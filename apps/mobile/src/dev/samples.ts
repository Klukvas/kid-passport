/** Synthetic data for the development gallery; never part of a production bundle. */
export const sample = {
  galleryTitle: 'Components',
  email: 'oksana@example.com',
  birthDate: '12.04.2020',
  bloodGroup: 'A (II) Rh+',
  allergen: 'Арахіс',
  emergencyUrl: 'https://kidpassport.example/e/synthetic-sample-token',
  children: [
    {
      name: 'Олександра-Вероніка Ґринчишина',
      years: 6,
      badges: [{ label: 'Алергія: арахіс', warning: true }, { label: 'Щеплення 14 січня' }],
      readOnly: false,
    },
    {
      name: 'Małgorzata-Stanisława Brzęczyszczykiewicz',
      years: 2,
      badges: [{ label: 'Wizyta 21 stycznia' }],
      readOnly: false,
    },
    {
      name: 'Марко Ґринчишин',
      years: 4,
      badges: [{ label: 'Алергія: пилок берези', warning: true }],
      readOnly: false,
    },
    { name: 'Zofia Wiśniewska', years: 1, badges: [], readOnly: true },
    { name: 'Яромир Ґринчишин', years: 11, badges: [], readOnly: false },
  ],
  events: [
    {
      date: '2027-01-14',
      title: 'Щеплення КПК, 2-га доза',
      subtitle: 'За календарем МОЗ заплановано — уточніть у лікаря',
    },
    { date: '2027-01-21', title: 'Педіатр, Марко', subtitle: '10:30 · Ірина Яківна Мельник' },
  ],
  stamps: [
    { id: 'a1', name: 'АДП, ревакцинація', date: '2026-09-03' },
    { id: 'b2', name: 'Поліомієліт', date: '2026-09-03' },
    { id: 'c3', name: 'КПК, 1-ша доза', date: '2021-04-20' },
    { id: 'd4', name: 'Гепатит B, 3-тя доза', date: null },
  ],
};
