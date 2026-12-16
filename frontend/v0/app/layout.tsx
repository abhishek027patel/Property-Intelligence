import type { Metadata, Viewport } from 'next'
import './globals.css'
import './motion.css'
import { MotionProvider } from '@/components/motion/motion-provider'
import SiteBanner from '@/components/site-banner'
import ErrorReporter from '@/components/error-reporter'

export const metadata: Metadata = {
  title: 'Property Intelligence — Know the property before you commit',
  description: 'AI-powered property intelligence for buying, selling, renovating, financing and managing with confidence.',
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#000000',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <ErrorReporter />
        <SiteBanner />
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  )
}
