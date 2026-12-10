'use client';

import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { SourceList } from './SourceList';
import { useCopyText } from '@/hooks/use-copy-text';
import { displayFont } from '@/lib/fonts';
import type { AtomicBlock, CurriculumUnit, PrimarySource } from '@/lib/types';

interface StepDetailsProps {
  stepNumber: number;
  totalSteps: number;
  getStudyPrompt: () => string;
  unit: CurriculumUnit;
  blocks: AtomicBlock[];
  sources: PrimarySource[];
  canStudy: boolean;
  studyLabel: string;
  onStudy: () => void;
}

export function StepDetails({ stepNumber, totalSteps, getStudyPrompt, unit, blocks, sources, canStudy, studyLabel, onStudy }: StepDetailsProps) {
  const { copy, result } = useCopyText();
  const [showSources, setShowSources] = useState(false);

  return (
    <section aria-labelledby="selected-step-title" className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-medium text-slate-500">Paso {stepNumber} de {totalSteps}</p>
          <h2 id="selected-step-title" className={`${displayFont.className} mt-1 text-xl font-bold leading-snug text-slate-900 sm:text-2xl`}>
            {unit.title}
          </h2>
          <p className="mt-1.5 max-w-[75ch] text-sm leading-relaxed text-slate-600 sm:text-base">{unit.summary}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canStudy && <button type="button" onClick={onStudy} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
            <BookOpen aria-hidden="true" className="size-4" /> {studyLabel}
          </button>}
          {canStudy && <button type="button" onClick={() => void copy(getStudyPrompt())} className="min-h-10 cursor-pointer rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Copiar guion de estudio</button>}
        </div>
      </div>

      {result === 'copied' && <p role="status" className="text-sm text-emerald-700">Guion copiado. Pégalo en tu asistente de IA.</p>}
      {result === 'error' && <p role="alert" className="text-sm text-red-700">No se pudo copiar el guion. Comprueba el permiso del portapapeles.</p>}

      {blocks.length > 0 && (
        <div className="border-t border-slate-100 pt-4">
          <h3 id="step-topics-title" className="text-sm font-semibold text-slate-900">Temas del paso</h3>
          <ol aria-labelledby="step-topics-title" className="mt-3 grid list-inside list-decimal gap-3 lg:grid-cols-2">
            {blocks.map((block) => (
              <li key={block.id} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4 marker:font-semibold marker:text-indigo-700">
                <h4 className="inline font-semibold leading-snug wrap-anywhere text-slate-900">{block.title}</h4>
                <p className="mt-2 text-sm leading-relaxed wrap-anywhere text-slate-700 sm:text-base">{block.competencies}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {sources.length > 0 && (
        <details onToggle={(event) => setShowSources(event.currentTarget.open)} className="border-t border-slate-100 pt-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Fuentes de este paso ({sources.length})</summary>
          {showSources && <SourceList sources={sources} />}
        </details>
      )}
    </section>
  );
}
