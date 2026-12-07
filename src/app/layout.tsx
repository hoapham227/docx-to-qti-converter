import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DOCX to Canvas QTI 1.2 Converter',
  description:
    'Convert classroom Word (.docx) quizzes into Canvas-compatible QTI 1.2 .zip packages with stimuli, metadata, and media.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
