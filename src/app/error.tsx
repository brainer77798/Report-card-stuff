'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/feedback';

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log the digest only: error messages may contain request data and must not reach third-party tools.
    console.error('Route error', error.digest);
  }, [error]);
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl items-center p-6">
      <div className="w-full">
        <ErrorState
          description={
            error.message.includes('Supabase configuration')
              ? error.message
              : 'An unexpected error occurred. You can try again; if it keeps happening, contact support and mention the reference below.'
          }
          action={
            <div className="grid gap-2">
              <Button onClick={reset}>Try again</Button>
              {error.digest && (
                <code className="text-muted-foreground text-xs">Ref: {error.digest}</code>
              )}
            </div>
          }
        />
      </div>
    </div>
  );
}
