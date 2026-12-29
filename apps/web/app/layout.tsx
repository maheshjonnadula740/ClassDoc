import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { APP_NAME } from '@classhub/shared';
import './globals.css';

export const metadata: Metadata = {
  title: APP_NAME,
  description: 'Multi-section academic management platform',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-950 text-neutral-50 antialiased">{children}</body>
    </html>
  );
}
