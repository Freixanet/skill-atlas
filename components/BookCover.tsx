'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { getApiUrl } from '@/lib/api-url';
import { isAllowedCoverUrl } from '@/lib/book-covers';
import { displayFont } from '@/lib/fonts';
import type { PrimarySource } from '@/lib/types';

interface BookCoverProps {
  source: PrimarySource;
  size?: 'sm' | 'md' | 'card';
}

// Client-side session cache so cover lookups never repeat when navigating steps or modals
const clientCoverCache = new Map<string, string | null>();

const HARDCOVER_PALETTES = [
  { bg: 'bg-[#1e293b]', accent: 'bg-indigo-400', text: 'text-white', muted: 'text-slate-300' },
  { bg: 'bg-[#1e3a5f]', accent: 'bg-sky-300', text: 'text-white', muted: 'text-sky-200' },
  { bg: 'bg-[#312e81]', accent: 'bg-indigo-300', text: 'text-white', muted: 'text-indigo-200' },
  { bg: 'bg-[#14532d]', accent: 'bg-emerald-300', text: 'text-white', muted: 'text-emerald-200' },
  { bg: 'bg-[#4c1d24]', accent: 'bg-rose-300', text: 'text-white', muted: 'text-rose-200' },
];

function hashTitle(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function shortAuthor(authorYear: string): string {
  return authorYear.replace(/\([^)]*\)/g, '').split(/[,&]/)[0]?.trim() || 'Fuente';
}

export function BookCover({ source, size = 'sm' }: BookCoverProps) {
  const initialValidUrl = isAllowedCoverUrl(source.coverUrl) ? source.coverUrl : null;
  const cacheKey = `${source.title}|${source.authorYear}`;

  const [fetchedMap, setFetchedMap] = useState<Record<string, string | null>>({});
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const effectiveUrl =
    initialValidUrl ??
    (cacheKey in fetchedMap
      ? fetchedMap[cacheKey]
      : clientCoverCache.has(cacheKey)
        ? (clientCoverCache.get(cacheKey) ?? null)
        : null);

  // Lookup real book cover on demand if source didn't already carry one (e.g. older saved maps)
  useEffect(() => {
    if (initialValidUrl || clientCoverCache.has(cacheKey)) {
      return;
    }

    const looksLikeBook =
      source.kind === 'PDF_CERRADO' ||
      /book|manual|guide|edition|edici[oó]n|what if/i.test(source.title);

    if (!looksLikeBook) {
      clientCoverCache.set(cacheKey, null);
      return;
    }

    let cancelled = false;
    const params = new URLSearchParams({
      title: source.title,
      author: source.authorYear,
    });

    const url = getApiUrl(`/api/books/cover?${params.toString()}`);
    if (!url) return;

    fetch(url)
      .then((res) => (res.ok ? res.json() : { coverUrl: null }))
      .then((data: { coverUrl?: string | null }) => {
        if (cancelled) return;
        const valid = isAllowedCoverUrl(data.coverUrl) ? data.coverUrl : null;
        clientCoverCache.set(cacheKey, valid);
        setFetchedMap((prev) => ({ ...prev, [cacheKey]: valid }));
      })
      .catch(() => {
        if (!cancelled) {
          clientCoverCache.set(cacheKey, null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, initialValidUrl, source.authorYear, source.kind, source.title]);

  const dimensions =
    size === 'card'
      ? 'w-[50px] h-[72px]'
      : size === 'md'
        ? 'w-[52px] h-[76px]'
        : 'w-[46px] h-[68px]';
  const showPhoto = Boolean(effectiveUrl && failedUrl !== effectiveUrl);

  if (showPhoto && effectiveUrl) {
    return (
      <div
        className={`${dimensions} relative shrink-0 rounded-[5px] overflow-hidden bg-slate-100 border border-slate-200/90 shadow-xs`}
      >
        <Image
          src={effectiveUrl}
          alt={`Portada de ${source.title}`}
          fill
          sizes={size === 'md' ? '64px' : '56px'}
          referrerPolicy="no-referrer"
          className="object-cover"
          onError={() => setFailedUrl(effectiveUrl)}
        />
        {/* Subtle tactile book spine highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/20 via-white/25 to-transparent"
        />
      </div>
    );
  }

  // Fallback for open papers/regulations vs commercial books without an indexed photo
  if (source.kind === 'AUTO_IA') {
    return (
      <div
        aria-hidden="true"
        className={`${dimensions} relative shrink-0 rounded-[5px] overflow-hidden bg-[#fafaf9] border border-slate-200/90 shadow-xs p-1.5 flex flex-col justify-between`}
      >
        <div className="space-y-1">
          <div className="h-[2px] w-full bg-emerald-500/80 rounded-full" />
          <p className="text-[7px] font-bold leading-[1.2] text-slate-800 line-clamp-4">
            {source.title}
          </p>
        </div>
        <p className="text-[6.5px] font-medium text-slate-500 truncate border-t border-slate-200/80 pt-0.5">
          {shortAuthor(source.authorYear)}
        </p>
      </div>
    );
  }

  const palette = HARDCOVER_PALETTES[hashTitle(source.title) % HARDCOVER_PALETTES.length];
  return (
    <div
      aria-hidden="true"
      className={`${dimensions} relative shrink-0 rounded-[5px] overflow-hidden ${palette.bg} border border-slate-900/15 shadow-xs pl-2.5 pr-1.5 py-1.5 flex flex-col justify-between`}
    >
      {/* Tactile hardcover spine crease */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-black/25 border-r border-white/15" />
      <div className="space-y-1">
        <div className={`h-[2px] w-4 rounded-full ${palette.accent}`} />
        <p className={`${displayFont.className} text-[7px] font-bold leading-[1.2] ${palette.text} line-clamp-4`}>
          {source.title}
        </p>
      </div>
      <p className={`text-[6.5px] font-medium ${palette.muted} truncate`}>
        {shortAuthor(source.authorYear)}
      </p>
    </div>
  );
}
