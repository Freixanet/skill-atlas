import localFont from 'next/font/local';

export const brandFont = localFont({
  src: './font-assets/bricolagegrotesque-500-700.woff2',
  weight: '500 700',
  display: 'swap',
});

export const bodyFont = localFont({
  src: [
    { path: './font-assets/atkinsonhyperlegiblenext-400-700.woff2', weight: '400 700', style: 'normal' },
    { path: './font-assets/atkinsonhyperlegiblenext-italic-400-700.woff2', weight: '400 700', style: 'italic' },
  ],
  display: 'swap',
});

export const monoFont = localFont({
  src: [
    { path: './font-assets/ibmplexmono-400.woff2', weight: '400' },
    { path: './font-assets/ibmplexmono-500.woff2', weight: '500' },
    { path: './font-assets/ibmplexmono-600.woff2', weight: '600' },
  ],
  display: 'swap',
  fallback: ['Courier New', 'monospace'],
  adjustFontFallback: false,
});
