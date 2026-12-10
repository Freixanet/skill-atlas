import { ExternalLink } from 'lucide-react';
import { BookCover } from './BookCover';
import type { PrimarySource } from '@/lib/types';

export function SourceList({ sources, showScope = false }: { sources: PrimarySource[]; showScope?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {sources.map((source) => (
        <li key={source.id} className="flex items-start gap-3 py-3">
          <BookCover source={source} />
          <div className="min-w-0 flex-1 wrap-anywhere">
            <p className="text-sm font-semibold text-slate-900">{source.title}</p>
            <p className="mt-0.5 text-sm text-slate-500">{source.authorYear}</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
              <span className="font-medium text-slate-600">
                {source.kind === 'PDF_CERRADO' ? 'Libro a conseguir' : 'Fuente abierta'}
              </span>
              {source.url && (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Abrir ${source.title}`}
                  className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                >
                  Abrir <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              )}
            </div>
            {showScope && source.scopeNote && (
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {source.scopeNote.replace(/\s*\(B\d+(?:,\s*B\d+)*\)/g, '').replace(/\s+\./g, '.').trim()}
              </p>
            )}
            {showScope && source.replicationWarning && <p className="mt-1 text-xs leading-relaxed text-amber-900">Nota empírica. {source.replicationWarning}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
