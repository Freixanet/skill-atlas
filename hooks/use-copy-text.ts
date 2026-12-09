'use client';

import { useEffect, useState } from 'react';

export function useCopyText() {
  const [result, setResult] = useState<'copied' | 'error' | null>(null);

  useEffect(() => {
    if (result !== 'copied') return;
    const timer = window.setTimeout(() => setResult(null), 4000);
    return () => window.clearTimeout(timer);
  }, [result]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setResult('copied');
    } catch {
      setResult('error');
    }
  }

  return { copy, result };
}
