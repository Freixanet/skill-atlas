import type { Metadata } from 'next';
import './globals.css';
import { bodyFont } from '@/lib/fonts';

export const metadata: Metadata = {
  title: 'SkillAtlas — Mapas completos de aprendizaje y libros esenciales',
  description:
    'Genera el mapa visual completo de cualquier disciplina junto con sus temas y libros clave con portada.',
  openGraph: {
    title: 'SkillAtlas — Mapas completos de aprendizaje y libros esenciales',
    description:
      'Genera el mapa visual completo de cualquier disciplina junto con sus temas y libros clave con portada.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SkillAtlas — Mapas completos de aprendizaje y libros esenciales',
    description:
      'Genera el mapa visual completo de cualquier disciplina junto con sus temas y libros clave con portada.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body
        suppressHydrationWarning
        className={`${bodyFont.className} bg-slate-50 text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900`}
      >
        {children}
      </body>
    </html>
  );
}
