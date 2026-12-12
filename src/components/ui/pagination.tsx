import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const PAGE_SIZE = 25;

export function pageRange(page: number, size = PAGE_SIZE) {
  const from = (Math.max(1, page) - 1) * size;
  return { from, to: from + size - 1 };
}

/** Server-rendered pagination: preserves other query params. */
export function Pagination({
  page,
  total,
  size = PAGE_SIZE,
  basePath,
  params = {},
}: {
  page: number;
  total: number;
  size?: number;
  basePath: string;
  params?: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1)
    return (
      <p className="text-muted-foreground pt-3 text-xs">
        {total} {total === 1 ? 'result' : 'results'}
      </p>
    );
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    q.set('page', String(p));
    return `${basePath}?${q.toString()}`;
  };
  return (
    <nav className="flex items-center justify-between pt-3" aria-label="Pagination">
      <p className="text-muted-foreground text-xs">
        Page {page} of {pages} · {total} results
      </p>
      <div className="flex gap-2">
        <Button
          asChild
          variant="outline"
          size="sm"
          aria-disabled={page <= 1}
          className={page <= 1 ? 'pointer-events-none opacity-50' : ''}
        >
          <Link href={href(page - 1)} aria-label="Previous page" prefetch={false}>
            <ChevronLeft /> Prev
          </Link>
        </Button>
        <Button
          asChild
          variant="outline"
          size="sm"
          aria-disabled={page >= pages}
          className={page >= pages ? 'pointer-events-none opacity-50' : ''}
        >
          <Link href={href(page + 1)} aria-label="Next page" prefetch={false}>
            Next <ChevronRight />
          </Link>
        </Button>
      </div>
    </nav>
  );
}
