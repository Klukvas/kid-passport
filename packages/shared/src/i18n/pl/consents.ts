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
  withdrawText: 'Wpisy objęte tą zgodą zostaną trwale usunięte.',
  exportFirst: 'Najpierw wyeksportuj dane',
  withdrawConfirm: 'Wycofaj i usuń',
  recordsToDelete_one: 'Zostanie usunięty {{count}} wpis.',
  recordsToDelete_few: 'Zostaną usunięte {{count}} wpisy.',
  recordsToDelete_many: 'Zostanie usuniętych {{count}} wpisów.',
  recordsToDelete_other: 'Zostanie usunięte {{count}} wpisu.',
} as const;
