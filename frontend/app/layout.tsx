import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { DialogHost } from '@/components/dialog';
import { ServiceWorkerRegister } from '@/components/pwa';
import { AuthProvider } from '@/lib/auth-context';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: 'HAAS · BML Munjal University',
  description: 'Hostel Allocation Automated System — real-time, self-service hostel and room allocation.',
  applicationName: 'BMU Hostels',
  appleWebApp: { capable: true, title: 'BMU Hostels', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#16203a' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-dvh font-sans">
        <AuthProvider>{children}</AuthProvider>
        <DialogHost />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
