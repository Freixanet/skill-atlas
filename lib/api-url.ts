export function getApiUrl(path: `/api/${string}`): string | null {
  const origin = process.env.NEXT_PUBLIC_API_ORIGIN;
  if (origin) return new URL(path, origin).href;
  return process.env.NEXT_PUBLIC_STATIC_EXPORT === '1' ? null : path;
}
