'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { SourceLink } from './SourceLink';
import { SourceList } from './SourceList';
import { useCopyText } from '@/hooks/use-copy-text';
import type { AtomicBlock, CurriculumUnit, PrimarySource } from '@/lib/types';

interface StepDetailsProps {
  getStudyPrompt: () => string;
  unit: CurriculumUnit;
  blocks: AtomicBlock[];
  sources: PrimarySource[];
}

export function StepDetails({ getStudyPrompt, unit, blocks, sources }: StepDetailsProps) {
  const { copy, result } = useCopyText();
  const [showSources, setShowSources] = useState(false);

  return (
    <section aria-labelledby="selected-step-title" className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="selected-step-title" className="text-xl font-bold leading-snug wrap-anywhere text-slate-900 sm:text-2xl">
            {unit.title}
          </h2>
          <p className="reading-text mt-1.5 text-slate-700">{unit.summary}</p>
        </div>
        <button
          type="button"
          aria-label="Copiar guion de estudio"
          title="Copiar guion de estudio"
          onClick={() => void copy(getStudyPrompt())}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          {result === 'copied' ? <Check aria-hidden="true" className="size-[18px] text-emerald-700" /> : <Copy aria-hidden="true" className="size-[18px]" />}
        </button>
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
                <p className="reading-text mt-2 text-slate-700">{block.competencies}</p>
                {block.sourceAnchors?.map(anchor => {
                  const source = sources.find(item => item.id === anchor.sourceId);
                  if (!source) return null;
                  return <div key={anchor.sourceId} className="mt-2 text-sm text-slate-600">
                    {source.url ? <SourceLink href={source.url} label={anchor.section} accessibleName={`${source.title} · ${anchor.section}`} /> : anchor.section}
                  </div>;
                })}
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
