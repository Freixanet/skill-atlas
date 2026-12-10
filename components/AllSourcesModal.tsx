'use client';

import type { Ref } from 'react';
import { Copy, X } from 'lucide-react';
import { SourceList } from './SourceList';
import { SourceLink } from './SourceLink';
import { useCopyText } from '@/hooks/use-copy-text';
import { formatApaBibliography } from '@/lib/curriculum-engine';
import type { Curriculum, GroundingCitation } from '@/lib/types';

interface AllSourcesModalProps {
  dialogRef: Ref<HTMLDialogElement>;
  open: boolean;
  curriculum: Curriculum;
  onClose: () => void;
}

function getCitationLabel({ title, uri, canonicalUri }: GroundingCitation) {
  const name = title.trim();
  if (name && !/^(?:https?:\/\/|www\.)/i.test(name)) return name;

  try {
    return new URL(canonicalUri ?? uri).hostname.replace(/^www\./i, '') || 'Ver referencia';
  } catch {
    return 'Ver referencia';
  }
}

export function AllSourcesModal({ dialogRef, open, curriculum, onClose }: AllSourcesModalProps) {
  const { copy, result } = useCopyText();
  const verificationSources = curriculum.verificationCitations ?? [];
  const sources = [
    ...curriculum.sources.filter(({ kind }) => kind === 'PDF_CERRADO'),
    ...curriculum.sources.filter(({ kind }) => kind === 'AUTO_IA'),
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="all-sources-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/35"
    >
      <div className="p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="all-sources-title" className="text-xl font-bold">Libros y fuentes del mapa</h2>
          <form method="dialog">
            <button type="submit" aria-label="Cerrar biblioteca" className="cursor-pointer rounded-lg p-2 text-slate-600 hover:bg-slate-100">
              <X aria-hidden="true" className="size-5" />
            </button>
          </form>
        </div>
        {open && (
          <>
            {sources.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => void copy(formatApaBibliography(curriculum))}
                  className="my-2 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <Copy aria-hidden="true" className="size-4" /> Copiar bibliografía
                </button>
                {result === 'copied' && <p role="status" className="text-sm text-emerald-700">Bibliografía copiada.</p>}
                {result === 'error' && <p role="alert" className="text-sm text-red-700">No se pudo copiar la bibliografía. Comprueba el permiso del portapapeles.</p>}
                <SourceList sources={sources} showScope />
              </>
            ) : (
              <p className="mt-3 text-sm text-slate-500">Este mapa no tiene libros ni recursos de estudio.</p>
            )}
            {verificationSources.length > 0 && (
              <details className="mt-4 border-t border-slate-100 pt-4 text-sm">
                <summary className="cursor-pointer font-semibold text-slate-900">
                  Fuentes de verificación ({verificationSources.length})
                </summary>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {verificationSources.map(citation => (
                    <li key={citation.uri} className="min-w-0 max-w-full">
                      <SourceLink href={citation.uri} label={getCitationLabel(citation)} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
