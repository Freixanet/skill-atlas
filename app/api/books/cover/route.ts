import { NextRequest, NextResponse } from 'next/server';
import { lookupBookCoverUrl } from '@/lib/book-covers';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawTitle = (searchParams.get('title') ?? '').trim();
  const rawAuthor = (searchParams.get('author') ?? '').trim();

  if (!rawTitle || rawTitle.length > 220) {
    return NextResponse.json({ coverUrl: null }, { status: 400 });
  }

  const safeAuthor = rawAuthor.slice(0, 140);
  const coverUrl = await lookupBookCoverUrl(rawTitle, safeAuthor);

  return NextResponse.json(
    { coverUrl },
    {
      headers: {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    }
  );
}
