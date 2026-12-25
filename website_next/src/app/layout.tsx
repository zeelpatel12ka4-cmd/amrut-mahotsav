import type { Metadata } from 'next';
import '@fontsource/noto-sans-gujarati/400.css';
import '@fontsource/noto-sans-gujarati/500.css';
import '@fontsource/noto-sans-gujarati/600.css';
import '@fontsource/noto-sans-gujarati/700.css';
import './globals.css';
import { I18nProvider } from '@/i18n/context';

export const metadata: Metadata = {
  title: 'Amrut Mahotsav 2026 | Alumni Registration & Check-in',
  description: 'Amrut Mahotsav 2026 (1952–2026) bilingual alumni registration, QR pass verification, and admin portal.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
