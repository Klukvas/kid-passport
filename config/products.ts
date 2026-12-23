/** Store product ids (App Store Connect and RevenueCat use the same ones) and their periods. */
export const storeProducts = { family_month: 'MONTH', family_year: 'YEAR' } as const;

/** The RevenueCat entitlement both store products unlock. */
export const storeEntitlement = 'family';

/**
 * Days of free trial on the web checkout; 0 means none. Creem products themselves must be set up
 * without a trial, otherwise a family could get one again with every new checkout.
 */
export const webTrialDays = 0;
