import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { evidenceKey } from '@/lib/learning-contract';

function getArxivId(url: URL) {
  if (url.hostname.replace(/^www\./, '') !== 'arxiv.org') return;
  return /^\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?)(?:\.pdf)?\/?$/i.exec(url.pathname)?.[1];
}

export function getSourceLinkKey(href: string) {
  const key = evidenceKey(href);
  if (!key) return '';
  const arxivId = getArxivId(new URL(key));
  return arxivId ? `arxiv:${arxivId}` : key;
}

export function getSourceLinkLabel(title: string, href: string) {
  const name = title.trim();
  try {
    const url = new URL(href);
    const host = url.hostname.replace(/^www\./i, '');
    const isCustomLabel = name && name.toLowerCase() !== host && !/^(?:https?:\/\/|www\.|\S+\.[a-z]{2,}\/)/i.test(name);
    if (isCustomLabel) return name;
    const arxivId = getArxivId(url);
    return arxivId ? `arXiv ${arxivId}` : host || 'Ver referencia';
  } catch {
    return name || 'Ver referencia';
  }
}

export function SourceLink({ href, label, accessibleName = typeof label === 'string' ? label : undefined }: { href: string; label: ReactNode; accessibleName?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={accessibleName}
      title={accessibleName}
      className="inline-flex max-w-full items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >
      <span className="max-w-[36ch] truncate">{label}</span>
      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
    </a>
  );
}
