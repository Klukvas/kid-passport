export const consents = {
  title: 'Zgody',
  healthData:
    'Wyrażam zgodę na przechowywanie wpisywanych przeze mnie danych o zdrowiu mojego dziecka.',
  documents: 'Wyrażam zgodę na przesyłanie i przechowywanie dokumentów mojego dziecka.',
  documentParsing:
    'Wyrażam zgodę na automatyczne odczytywanie tekstu zaświadczeń. Przetwarzanie odbywa się w krajach UE.',
  revocable: 'Zgodę można wycofać w ustawieniach.',
  grantedOn: 'Udzielona {{date}}',
  withdraw: 'Wycofaj zgodę',
  withdrawTitle: 'Wycofać zgodę?',
  withdrawText: {
    HEALTH_DATA:
      'Objęte tą zgodą dane o zdrowiu (alergie, leki, stałe dolegliwości, wizyty, szczepienia, grupa krwi, notatki) zostaną trwale usunięte.',
    DOCUMENTS: 'Objęte tą zgodą dokumenty i pliki zostaną trwale usunięte.',
    DOCUMENT_PARSING:
      'Nowe zaświadczenia nie będą odczytywane. Zapisane dane i dokumenty pozostaną.',
  },
  exportFirst: 'Najpierw wyeksportuj dane',
  withdrawConfirm: {
    HEALTH_DATA: 'Wycofaj i usuń',
    DOCUMENTS: 'Wycofaj i usuń',
    DOCUMENT_PARSING: 'Wycofaj',
  },
  recordsToDelete_one: 'Zostanie usunięty {{count}} wpis.',
  recordsToDelete_few: 'Zostaną usunięte {{count}} wpisy.',
  recordsToDelete_many: 'Zostanie usuniętych {{count}} wpisów.',
  recordsToDelete_other: 'Zostanie usunięte {{count}} wpisu.',
  withdrawnNoticeTitle: 'Zgoda wycofana',
  withdrawnNoticeText: {
    done: 'Drugi rodzic wycofał zgodę. Usunięto wpisy przechowywane tylko na jej podstawie.',
    scheduled:
      'Drugi rodzic wycofał zgodę. Wpisy przechowywane tylko na jej podstawie zostaną usunięte w ciągu 24 godzin.',
  },
  withdrawnResult: {
    done: 'Zgoda wycofana.',
    scheduled:
      'Zgoda wycofana. Wpisy zostaną usunięte w ciągu 24 godzin, gdy będzie gotowa kopia danych dla osoby usuniętej z rodziny.',
  },
} as const;
