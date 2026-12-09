'use client';

import type { Ref } from 'react';
import { X } from 'lucide-react';
import { displayFont } from '@/lib/fonts';

interface ExploreModalProps {
  dialogRef: Ref<HTMLDialogElement>;
  onSelectTopic: (topic: string) => void;
}

const CURATED_TOPICS = [
  'Finanzas cuantitativas',
  'Rust y programación de sistemas',
  'Arquitectura de sistemas distribuidos',
  'Copywriting de respuesta directa',
  'Diseño de productos digitales (UX/UI)',
  'Aprendizaje automático moderno (ML)',
];

export function ExploreModal({ dialogRef, onSelectTopic }: ExploreModalProps) {
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="explore-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/35"
    >
      <div className="p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="explore-modal-title" className={`${displayFont.className} text-xl font-bold`}>Ideas para un mapa</h2>
          <form method="dialog">
            <button type="submit" aria-label="Cerrar ideas" className="cursor-pointer rounded-lg p-2 text-slate-600 hover:bg-slate-100">
              <X aria-hidden="true" className="size-5" />
            </button>
          </form>
        </div>
        <ul className="mt-3 space-y-1">
          {CURATED_TOPICS.map((topic) => (
            <li key={topic}>
              <button
                type="button"
                onClick={() => onSelectTopic(topic)}
                className="min-h-11 w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                {topic}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
