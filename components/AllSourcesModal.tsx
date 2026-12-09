'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Copy, Check, ExternalLink, BookMarked, Globe } from 'lucide-react';
import { BookCover } from './BookCover';
import { formatApaBibliography } from '@/lib/curriculum-engine';
import { displayFont } from '@/lib/fonts';
import type { Curriculum } from '@/lib/types';

interface AllSourcesModalProps {
  open: boolean;
  curriculum: Curriculum;
  onClose: () => void;
}

function cleanScopeNote(note: string): string {
  return note
    .replace(/\s*\(B\d+(?:,\s*B\d+)*\)/g, '')
    .replace(/\s+\./g, '.')
    .trim();
}

export function AllSourcesModal({ open, curriculum, onClose }: AllSourcesModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const closedBooks = useMemo(
    () => curriculum.sources.filter((s) => s.kind === 'PDF_CERRADO'),
    [curriculum.sources]
  );

  const openSources = useMemo(
    () => curriculum.sources.filter((s) => s.kind === 'AUTO_IA'),
    [curriculum.sources]
  );
  const verificationSources = curriculum.verificationCitations ?? [];

  if (!open) return null;

  function handleCopyAll() {
    navigator.clipboard.writeText(formatApaBibliography(curriculum)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="all-sources-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[82vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="all-sources-title" className={`${displayFont.className} text-xl font-bold text-slate-900 leading-snug`}>
              Libros y fuentes del mapa
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">{curriculum.title}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Lista copiada' : 'Copiar lista'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar lista de libros"
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Closed Books */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <BookMarked className="w-4 h-4 text-indigo-600" />
              Libros o documentos a conseguir ({closedBooks.length})
            </div>

            {closedBooks.length === 0 ? (
              <p className="text-sm text-slate-500">
                No necesitas conseguir ningún libro cerrado para este mapa.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {closedBooks.map((s) => (
                  <li key={s.id} className="p-4 bg-white flex items-center gap-4">
                    <BookCover source={s} size="md" />
                    <div className="min-w-0 flex-1 h-[76px] flex flex-col justify-between">
                      <div className="min-w-0 space-y-0.5">
                        <p title={s.title} className="text-sm font-semibold text-slate-900 leading-[1.3] truncate">
                          {s.title}
                        </p>
                        <p title={s.authorYear} className="text-[13px] text-slate-500 leading-[1.3] truncate">
                          {s.authorYear}
                        </p>
                      </div>
                      <p className="text-xs text-slate-600 leading-[1.35] line-clamp-2">
                        {cleanScopeNote(s.scopeNote)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Open Online Sources */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-emerald-600" />
              Fuentes abiertas disponibles online ({openSources.length})
            </div>

            {openSources.length === 0 ? (
              <p className="text-sm text-slate-500">Sin fuentes abiertas adicionales.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {openSources.map((s) => (
                  <li key={s.id} className="p-4 bg-white flex items-center justify-between gap-3">
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <BookCover source={s} size="md" />
                      <div className="min-w-0 flex-1 h-[76px] flex flex-col justify-between">
                        <div className="min-w-0 space-y-0.5">
                          <p title={s.title} className="text-sm font-semibold text-slate-900 leading-[1.3] truncate">
                            {s.title}
                          </p>
                          <p title={s.authorYear} className="text-[13px] text-slate-500 leading-[1.3] truncate">
                            {s.authorYear}
                          </p>
                        </div>
                        <p className="text-xs text-slate-600 leading-[1.35] line-clamp-2">
                          {cleanScopeNote(s.scopeNote)}
                        </p>
                      </div>
                    </div>
                    {s.url && (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline shrink-0 cursor-pointer"
                      >
                        Abrir
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {verificationSources.length > 0 && (
            <details className="rounded-xl border border-slate-200 px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-900">
                Fuentes de verificación ({verificationSources.length})
              </summary>
              <ul className="mt-2 space-y-2 pl-4">
                {verificationSources.map(({ uri, title }) => (
                  <li key={uri}>
                    <a
                      href={uri}
                      target="_blank"
                      rel="noreferrer"
                      className="break-words font-medium text-indigo-700 underline underline-offset-2"
                    >
                      {title}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
