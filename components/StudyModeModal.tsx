'use client';

import React, { useEffect, useState } from 'react';
import { X, Copy, Check, BookOpen } from 'lucide-react';
import { BookCover } from './BookCover';
import { displayFont } from '@/lib/fonts';
import type { AtomicBlock, CurriculumUnit, PrimarySource } from '@/lib/types';

interface StudyModeModalProps {
  open: boolean;
  stepNumber: number;
  totalSteps: number;
  curriculumTitle: string;
  unit: CurriculumUnit;
  blocks: AtomicBlock[];
  closedBooks: PrimarySource[];
  openSources: PrimarySource[];
  onClose: () => void;
}

export function StudyModeModal({
  open,
  stepNumber,
  totalSteps,
  curriculumTitle,
  unit,
  blocks,
  closedBooks,
  openSources,
  onClose,
}: StudyModeModalProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const allStepSources = [...closedBooks, ...openSources];

  function handleCopyStudyPrompt() {
    const topicsText = blocks
      .map((b, i) => `${i + 1}. ${b.title}: ${b.competencies}`)
      .join('\n');
    const booksText = allStepSources
      .map((s) => `- ${s.title} (${s.authorYear})`)
      .join('\n');

    const prompt = `Quiero estudiar el Paso ${stepNumber} de ${totalSteps} del mapa "${curriculumTitle}":
Tema principal: ${unit.title}
Resumen: ${unit.summary}

Temas que debemos cubrir paso a paso:
${topicsText}

Libros y fuentes de referencia para este paso:
${booksText}

Explícame el primer tema de forma clara, concreta y con un caso real antes de pasar a la teoría, y cierra cada bloque con un reto breve de 20 segundos.`;

    navigator.clipboard.writeText(prompt).catch(() => {});
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2200);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-mode-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[84vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="study-mode-title"
                className={`${displayFont.className} text-xl font-bold text-slate-900 leading-snug truncate`}
              >
                Modo Estudio · Paso {stepNumber} de {totalSteps}
              </h2>
              <p className="text-sm text-slate-500 truncate">{unit.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modo estudio"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="rounded-xl bg-indigo-50/70 border border-indigo-200/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900">
                Lleva este paso a tu IA favorita
              </p>
              <p className="text-sm text-slate-600">
                Copia el guion exacto de este paso junto con sus libros de referencia.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyStudyPrompt}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedPrompt ? 'Guion copiado' : 'Copiar guion del paso'}
            </button>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Orden de estudio en este paso ({blocks.length})
            </h3>
            <ol className="space-y-2.5">
              {blocks.map((block, idx) => (
                <li
                  key={block.id}
                  className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-1"
                >
                  <p className="text-base font-semibold text-slate-900 leading-snug">
                    {idx + 1}. {block.title}
                  </p>
                  <p className="text-sm text-slate-600 leading-relaxed">{block.competencies}</p>
                </li>
              ))}
            </ol>
          </div>

          {allStepSources.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Material de apoyo para este paso ({allStepSources.length})
              </h3>
              <ul className="space-y-2.5">
                {allStepSources.map((src) => (
                  <li
                    key={src.id}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 flex items-start gap-3.5"
                  >
                    <BookCover source={src} size="sm" />
                    <div className="min-w-0 space-y-0.5 pt-0.5">
                      <p className="text-base font-semibold text-slate-900 leading-snug">
                        {src.title}
                      </p>
                      <p className="text-sm text-slate-500">{src.authorYear}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
