export const members = {
  title: 'Członkowie',
  you: 'Ty',
  owner: 'Właściciel',
  expired: 'Dostęp wygasł',
  accessUntil: 'Dostęp do',
  changeRole: 'Zmień rolę',
  remove: 'Usuń z rodziny',
  leave: 'Opuść rodzinę',
  removeTitle: 'Usunąć tę osobę?',
  leaveTitle: 'Opuścić rodzinę?',
  removeText: 'Dostęp skończy się przy następnym zapytaniu.',
  parentEndText:
    'Otwarte zaproszenia, linki i kody QR rodziny zostaną wyłączone. Ta osoba będzie mieć 14 dni na pobranie kopii danych.',
  recordsWarning:
    'Wpisy, dla których drugie z rodziców nie wyraziło zgody, zostaną bezpowrotnie usunięte.',
  notices: {
    member: {
      joined: {
        title: 'Nowa osoba',
        text: 'Do rodziny dołączyła nowa osoba.',
      },
      removedYou: {
        title: 'Dostęp zakończony',
        text: 'Usunięto Cię z rodziny.',
      },
      youLeft: {
        title: 'Rodzina opuszczona',
        text: 'Twój dostęp do rodziny się zakończył.',
      },
      removed: {
        title: 'Usunięto osobę',
        text: 'Ta osoba nie ma już dostępu do rodziny.',
      },
      left: {
        title: 'Ktoś opuścił rodzinę',
        text: 'Jedna z osób opuściła rodzinę.',
      },
      roleChanged: {
        title: 'Zmiana roli',
        text: 'Zmieniono Twoją rolę w rodzinie.',
      },
      termChanged: {
        title: 'Zmiana terminu',
        text: 'Zmieniono termin Twojego dostępu.',
      },
      recordsWaiting: {
        title: 'Wpisy czekają',
        text: 'Część wpisów zostanie usunięta w ciągu doby. Wyraź zgodę, aby je zachować.',
      },
      parentEnded: {
        title: 'Zmiana wśród rodziców',
        text: 'Jedna z osób nie ma już dostępu rodzica. Otwarte zaproszenia zostały wyłączone.',
      },
    },
    emergency: {
      reissue: {
        title: 'Utwórz kody QR na nowo',
        text: 'Linki i kody QR rodziny zostały wyłączone. W razie potrzeby utwórz nowe.',
      },
    },
    ownership: {
      snapshot: {
        title: 'Kopia danych',
        text: 'Nowy właściciel usuwa część wpisów. Możesz pobrać kopię danych.',
      },
      requested: {
        title: 'Prośba o przekazanie rodziny',
        text: 'Drugie z rodziców prosi o prawa właściciela. Możesz zgłosić sprzeciw.',
      },
      transferred: {
        title: 'Nowy właściciel rodziny',
        text: 'Prawa właściciela zostały przekazane.',
      },
      objected: {
        title: 'Prośba odrzucona',
        text: 'Właściciel sprzeciwił się przekazaniu rodziny.',
      },
      canceled: {
        title: 'Prośba anulowana',
        text: 'Prośba o przekazanie rodziny została anulowana.',
      },
    },
    child: {
      deleted: {
        title: 'Profil usunięty',
        text: 'Profil dziecka usunięto. Można go przywrócić przez 30 dni.',
      },
      restored: {
        title: 'Profil przywrócony',
        text: 'Profil dziecka przywrócono.',
      },
      archived: {
        title: 'Profil w archiwum',
        text: 'Profil dziecka przeniesiono do archiwum.',
      },
      adultSoon: {
        title: 'Zbliża się pełnoletność',
        text: 'Pełnoletność: {{date}}. Pomyśl o zachowaniu kopii danych.',
      },
      adult: {
        title: 'Pełnoletność',
        text: 'Wybierz: pobrać kopię danych i przenieść profil do archiwum albo go usunąć.',
      },
    },
  },
} as const;
