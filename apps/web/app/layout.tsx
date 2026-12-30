import type { Metadata } from 'next';
import { ReactNode } from 'react';
import { AuthProvider } from '@/components/auth';
import './globals.css';

export const metadata: Metadata = {
  title: 'School ERP',
  description: 'Enterprise School Management ERP',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
