import type {NextConfig} from 'next';

const staticExport = process.env.SKILL_ATLAS_STATIC_EXPORT === '1';
const pagesOrigin = process.env.PAGES_FRONTEND_ORIGIN;
const learningRuntimeFiles = [
  './node_modules/pyodide/*',
  './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
];

const nextConfig: NextConfig = {
  // Pages serves the UI. API route handlers use route.ts and run on the server build.
  ...(staticExport ? {
    basePath: process.env.PAGES_BASE_PATH ?? '/skill-atlas',
    pageExtensions: ['tsx', 'jsx'],
  } : {}),
  env: {
    NEXT_PUBLIC_STATIC_EXPORT: staticExport ? '1' : '0',
  },
  reactStrictMode: true,
  serverExternalPackages: ['pdf-parse', 'pyodide'],
  outputFileTracingIncludes: {
    '/api/orchestrator/study': learningRuntimeFiles,
    '/api/orchestrator/exam': learningRuntimeFiles,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Allow access to remote book cover and placeholder images.
  images: {
    unoptimized: staticExport,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'covers.openlibrary.org',
        port: '',
        pathname: '/b/**',
      },
    ],
  },
  output: staticExport ? 'export' : 'standalone',
  outputFileTracingRoot: __dirname,
  ...(!staticExport && pagesOrigin ? {
    async headers() {
      return [
        {
          source: '/api/:path*',
          has: [{ type: 'header', key: 'origin', value: pagesOrigin.replaceAll('.', '\\.') }],
          headers: [
            { key: 'Access-Control-Allow-Origin', value: pagesOrigin },
            { key: 'Access-Control-Allow-Methods', value: 'GET, POST, OPTIONS' },
            { key: 'Access-Control-Allow-Headers', value: 'Content-Type, Authorization' },
            { key: 'Vary', value: 'Origin' },
          ],
        },
      ];
    },
  } : {}),
  transpilePackages: ['motion'],
  webpack: (config, {dev}) => {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
