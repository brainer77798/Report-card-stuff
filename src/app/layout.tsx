import type { Metadata, Viewport } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { Toaster } from 'sonner';
import { ThemeProvider } from '@/components/layout/theme';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'GradePilot — gradebook, planner and academic management',
    template: '%s · GradePilot',
  },
  description:
    'GradePilot is a gradebook, attendance, planning and analytics platform for teachers, students and schools.',
  applicationName: 'GradePilot',
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7fb' },
    { media: '(prefers-color-scheme: dark)', color: '#080c1d' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="min-h-dvh font-sans">
        <a
          href="#main"
          className="focus:bg-primary focus:text-primary-foreground sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <ThemeProvider>
          {children}
          <Toaster
            position="top-right"
            richColors
            closeButton
            toastOptions={{ classNames: { toast: 'rounded-xl' } }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
