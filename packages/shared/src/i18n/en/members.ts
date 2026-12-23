export const members = {
  title: 'Members',
  you: 'You',
  owner: 'Owner',
  expired: 'Access has ended',
  accessUntil: 'Access until',
  changeRole: 'Change role',
  remove: 'Remove from the family',
  leave: 'Leave the family',
  removeTitle: 'Remove this member?',
  leaveTitle: 'Leave the family?',
  removeText: 'Access ends with their next request.',
  parentEndText:
    'Open invitations, links and QR codes of the family will be switched off. The person has 14 days to get a copy of the data.',
  recordsWarning:
    'Records that the other parent has given no consent for will be deleted for good.',
  notices: {
    member: {
      joined: {
        title: 'New member',
        text: 'Someone joined the family.',
      },
      removedYou: {
        title: 'Access ended',
        text: 'You were removed from the family.',
      },
      youLeft: {
        title: 'You left the family',
        text: 'Your access to the family has ended.',
      },
      removed: {
        title: 'Member removed',
        text: 'This person no longer has access to the family.',
      },
      left: {
        title: 'Member left',
        text: 'A member left the family.',
      },
      roleChanged: {
        title: 'Role changed',
        text: 'Your role in the family was changed.',
      },
      termChanged: {
        title: 'Term changed',
        text: 'The term of your access was changed.',
      },
      recordsWaiting: {
        title: 'Records waiting',
        text: 'Some records will be deleted within a day. Give your consent to keep them.',
      },
      parentEnded: {
        title: 'A change among parents',
        text: 'One person no longer has parental access. Open invitations were switched off.',
      },
    },
    emergency: {
      reissue: {
        title: 'Create your QR codes again',
        text: 'Links and QR codes of the family were switched off. Create new ones if you need them.',
      },
    },
    ownership: {
      snapshot: {
        title: 'A copy of the data',
        text: 'The new owner is removing some records. You can get a copy of the data.',
      },
      requested: {
        title: 'Ownership request',
        text: 'The other parent asks to become the owner. You can object.',
      },
      transferred: {
        title: 'New family owner',
        text: 'Ownership was transferred.',
      },
      objected: {
        title: 'Request declined',
        text: 'The owner objected to the transfer.',
      },
      canceled: {
        title: 'Request canceled',
        text: 'The ownership request was canceled.',
      },
    },
    child: {
      deleted: {
        title: 'Profile deleted',
        text: 'A child profile was deleted. It can be restored for 30 days.',
      },
      restored: {
        title: 'Profile restored',
        text: 'A child profile was restored.',
      },
      archived: {
        title: 'Profile archived',
        text: 'A child profile was moved to the archive.',
      },
      adultSoon: {
        title: 'Coming of age soon',
        text: 'Coming of age is on {{date}}. Think about keeping a copy of the data.',
      },
      adult: {
        title: 'Coming of age',
        text: 'Choose: keep a copy of the data and archive the profile, or delete it.',
      },
    },
  },
} as const;
