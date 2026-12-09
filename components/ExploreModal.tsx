'use client';

import React, { useEffect } from 'react';
import { X, Compass } from 'lucide-react';
import { displayFont } from '@/lib/fonts';

interface ExploreModalProps {
  open: boolean;
  onClose: () => void;
  onSelectTopic: (topic: string) => void;
}

const CURATED_TOPICS = [
  {
    title: 'Finanzas Cuantitativas',
    meta: 'Nivel: Avanzado · Estimado: 14 semanas',
    desc: 'Cálculo estocástico, valoración de derivados, gestión de riesgo y microestructura.',
  },
  {
    title: 'Rust y Programación de Sistemas',
    meta: 'Nivel: Intermedio · Estimado: 10 semanas',
    desc: 'Ownership, concurrencia sin data races, memoria de bajo nivel y rendimiento.',
  },
  {
    title: 'Arquitectura de Sistemas Distribuidos',
    meta: 'Nivel: Avanzado · Estimado: 12 semanas',
    desc: 'Consenso (Raft/Paxos), replicación, particionado y resiliencia en producción.',
  },
  {
    title: 'Copywriting de Respuesta Directa',
    meta: 'Nivel: Intermedio · Estimado: 6 semanas',
    desc: 'Investigación de audiencia, estructuras persuasivas, ofertas y pruebas A/B.',
  },
  {
    title: 'Diseño de Productos Digitales (UX/UI)',
    meta: 'Nivel: Intermedio · Estimado: 8 semanas',
    desc: 'Arquitectura de información, sistemas de diseño, tipografía y usabilidad.',
  },
  {
    title: 'Aprendizaje Automático Moderno (ML)',
    meta: 'Nivel: Avanzado · Estimado: 14 semanas',
    desc: 'Fundamentos estadísticos, optimización, transformers y evaluación rigurosa.',
  },
];

export function ExploreModal({ open, onClose, onSelectTopic }: ExploreModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="explore-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[82vh] bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Compass className="w-4 h-4" />
            </span>
            <div>
              <h2
                id="explore-modal-title"
                className={`${displayFont.className} text-xl font-bold text-slate-900 leading-snug`}
              >
                Explorar disciplinas
              </h2>
              <p className="text-sm text-slate-500">
                Elige un tema para rellenar el generador y crear su mapa completo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar explorar"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {CURATED_TOPICS.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => {
                  onSelectTopic(item.title);
                  onClose();
                }}
                className="text-left rounded-xl border border-slate-200/90 hover:border-indigo-400 hover:bg-indigo-50/30 p-4 space-y-1.5 transition-all cursor-pointer"
              >
                <p className={`${displayFont.className} text-base font-bold text-slate-900 leading-snug`}>
                  {item.title}
                </p>
                <p className="text-xs font-medium text-indigo-600">{item.meta}</p>
                <p className="text-sm text-slate-600 leading-snug">{item.desc}</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
