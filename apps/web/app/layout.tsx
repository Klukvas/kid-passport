import type { ReactNode } from 'react';
import { brand } from '@kp/config';

export const metadata = { title: brand.name };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uk">
      <body>{children}</body>
    </html>
  );
}
