import dynamic from 'next/dynamic';
import { BookCover } from './BookCover';
import { SourceLink } from './SourceLink';
import type { PrimarySource } from '@/lib/types';

const SourceNote = dynamic(() => import('./SourceNote'));

export function SourceList({ sources, showScope = false }: { sources: PrimarySource[]; showScope?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {sources.map((source) => {
        const isBook = source.kind === 'PDF_CERRADO';
        const linkLabel = isBook ? 'Ver libro' : 'Ver fuente';
        return (
          <li key={source.id} className="flex items-start gap-3 py-3">
            <BookCover source={source} />
            <div className="min-w-0 flex-1 wrap-anywhere">
              <p className="text-base font-semibold leading-snug text-slate-900">{source.title}</p>
              <p className="mt-0.5 text-sm text-slate-500">{source.authorYear}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <span className="font-medium text-slate-600">
                  {isBook ? 'Libro a conseguir' : 'Fuente abierta'}
                </span>
                {source.url && (
                  <SourceLink href={source.url} label={linkLabel} accessibleName={`${linkLabel} · ${source.title}`} />
                )}
              </div>
              {showScope && source.scopeNote && (
                <SourceNote
                  text={source.scopeNote.replace(/\s*\(B\d+(?:,\s*B\d+)*\)/g, '').replace(/\s+\./g, '.').trim()}
                  className="text-slate-700"
                />
              )}
              {showScope && source.replicationWarning && (
                <SourceNote text={`Nota empírica. ${source.replicationWarning}`} className="text-amber-900" />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
