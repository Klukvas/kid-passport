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
  withdrawText: 'The entries covered by this consent will be permanently deleted.',
  exportFirst: 'Export the data first',
  withdrawConfirm: 'Withdraw and delete',
  recordsToDelete_one: '{{count}} entry will be deleted.',
  recordsToDelete_other: '{{count}} entries will be deleted.',
} as const;
