import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

export function getSourceLinkLabel(title: string, href: string) {
  const name = title.trim();
  if (name && !/^(?:https?:\/\/|www\.|\S+\.[a-z]{2,}\/)/i.test(name)) return name;

  try {
    return new URL(href).hostname.replace(/^www\./i, '') || 'Ver referencia';
  } catch {
    return 'Ver referencia';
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
