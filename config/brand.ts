// Next.js and Expo inline only literal `process.env.NAME` reads of their public prefixes,
// so every variant has to be spelled out.
export const brand = {
  name:
    process.env.NEXT_PUBLIC_BRAND_NAME ||
    process.env.EXPO_PUBLIC_BRAND_NAME ||
    process.env.BRAND_NAME ||
    'Kid Passport',
  domain:
    process.env.NEXT_PUBLIC_BRAND_DOMAIN ||
    process.env.EXPO_PUBLIC_BRAND_DOMAIN ||
    process.env.BRAND_DOMAIN ||
    'kidpassport.example',
  supportEmail:
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL ||
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL ||
    process.env.SUPPORT_EMAIL ||
    'support@kidpassport.example',
  // Native build identifiers: read by app.config.ts in Node; app bundles see only the defaults.
  app: {
    slug: process.env.EXPO_SLUG || 'kid-passport',
    scheme: process.env.APP_SCHEME || 'kidpassport',
    bundleId: process.env.APP_BUNDLE_ID || 'com.example.kidpassport',
  },
};
