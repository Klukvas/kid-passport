import { Platform } from 'react-native';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';

/** iOS only: the Android app is consumption-only and never configures the module. */
export const purchases = {
  available: Platform.OS === 'ios',
  configure(apiKey: string, appUserId: string): void {
    if (Platform.OS !== 'ios') return;
    Purchases.configure({ apiKey, appUserID: appUserId });
  },
  async packages(): Promise<PurchasesPackage[]> {
    if (Platform.OS !== 'ios') return [];
    return (await Purchases.getOfferings()).current?.availablePackages ?? [];
  },
  async buy(item: PurchasesPackage): Promise<void> {
    if (Platform.OS !== 'ios') return;
    await Purchases.purchasePackage(item);
  },
  async restore(): Promise<void> {
    if (Platform.OS !== 'ios') return;
    await Purchases.restorePurchases();
  },
};
