export const consents = {
  title: 'Consents',
  healthData: 'I consent to storing the health data about my child that I enter.',
  documents: 'I consent to uploading and storing my child’s documents.',
  documentParsing:
    'I consent to automatic reading of the text in medical notes. It is processed in EU countries.',
  revocable: 'You can withdraw consent in settings.',
  grantedOn: 'Given on {{date}}',
  withdraw: 'Withdraw consent',
  withdrawTitle: 'Withdraw consent?',
  withdrawText: {
    HEALTH_DATA:
      'The health data covered by this consent (allergies, medications, ongoing conditions, visits, vaccinations, blood group, notes) will be permanently deleted.',
    DOCUMENTS: 'The documents and files covered by this consent will be permanently deleted.',
    DOCUMENT_PARSING: 'New medical notes will not be read. Saved data and documents stay.',
  },
  exportFirst: 'Export the data first',
  withdrawConfirm: {
    HEALTH_DATA: 'Withdraw and delete',
    DOCUMENTS: 'Withdraw and delete',
    DOCUMENT_PARSING: 'Withdraw',
  },
  recordsToDelete_one: '{{count}} entry will be deleted.',
  recordsToDelete_other: '{{count}} entries will be deleted.',
  withdrawnNoticeTitle: 'Consent withdrawn',
  withdrawnNoticeText: {
    done: 'The other parent withdrew a consent. Entries kept only on that basis have been deleted.',
    scheduled:
      'The other parent withdrew a consent. Entries kept only on that basis will be deleted within 24 hours.',
  },
  withdrawnResult: {
    done: 'Consent withdrawn.',
    scheduled:
      'Consent withdrawn. The entries will be deleted within 24 hours, once the data copy for the removed family member is ready.',
  },
} as const;
