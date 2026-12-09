'use client';

import { Info } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

// Keep the estimate supplied by the map. Only extract an explicitly stated week count.
function splitEstimate(value: string) {
  const text = value.trim();
  const match = /\b(?:\d+(?:[.,]\d+)?(?:\s*(?:[-–—]|a|y)\s*\d+(?:[.,]\d+)?)?|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\s+semanas?\b/i.exec(text);
  if (!match) return { weeks: '—', details: text };

  const prefix = text.slice(0, match.index).trim();
  const suffix = text.slice(match.index + match[0].length).trim();
  const details = /^(?:entre)?$/i.test(prefix)
    ? suffix.replace(/^[:;,–—-]\s*/, '').replace(/^\(([\s\S]*)\)$/, '$1').replace(/^\.$/, '').trim()
    : text;
  return { weeks: match[0], details };
}

export function EstimateSummary({ duration }: { duration: string }) {
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const [offset, setOffset] = useState<number | null>(null);
  const { weeks, details } = splitEstimate(duration);

  useEffect(() => {
    if (offset === null) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') setOffset(null);
    }
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.contains(event.target)) setOffset(null);
    }
    window.addEventListener('keydown', dismiss);
    window.addEventListener('pointerdown', dismissOutside);
    return () => {
      window.removeEventListener('keydown', dismiss);
      window.removeEventListener('pointerdown', dismissOutside);
    };
  }, [offset]);

  function show(trigger: HTMLElement) {
    const width = Math.min(256, window.innerWidth - 32);
    const left = trigger.getBoundingClientRect().left;
    setOffset(Math.min(0, window.innerWidth - 16 - width - left));
  }

  return (
    <span className="inline-flex items-center gap-1">
      <span>Estimado: <span className="font-medium text-slate-700">{weeks}</span></span>
      {details && (
        <span
          ref={trigger}
          className="relative inline-flex"
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') show(event.currentTarget);
          }}
          onPointerLeave={(event) => {
            if (!event.currentTarget.contains(document.activeElement)) setOffset(null);
          }}
          onFocus={(event) => show(event.currentTarget)}
          onBlur={() => setOffset(null)}
        >
          <button
            type="button"
            aria-label="Detalles de la estimación"
            aria-describedby={id}
            className="inline-flex size-6 items-center justify-center rounded-full text-slate-500 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-600"
            onClick={(event) => {
              const button = event.currentTarget;
              button.focus();
              if (button.parentElement) show(button.parentElement);
            }}
          >
            <Info aria-hidden="true" className="size-3.5" />
          </button>
          <span
            id={id}
            role="tooltip"
            className={offset === null ? 'sr-only' : 'absolute top-full z-20 w-64 max-w-[calc(100vw-2rem)] pt-1 pointer-coarse:pointer-events-none'}
            style={offset === null ? undefined : { left: offset }}
          >
            <span className="block rounded-lg border border-slate-200 bg-white p-2.5 text-xs leading-5 text-slate-700 shadow-md">
              {details}
            </span>
          </span>
        </span>
      )}
    </span>
  );
}
