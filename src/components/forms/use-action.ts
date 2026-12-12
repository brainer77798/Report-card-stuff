'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { ActionResult } from '@/lib/action';

const NETWORK_MESSAGE = 'We could not reach the server. Check your connection and try again.';

/**
 * Runs a server action from a button (no form). Shows a toast with the result and refreshes the server-rendered
 * data on success. Errors come back as text from the server; they are never thrown into the UI.
 */
export function useActionRunner() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  const run = React.useCallback(
    <T>(
      action: () => Promise<ActionResult<T>>,
      options: { success?: string; onSuccess?: (data: T) => void } = {},
    ) => {
      startTransition(async () => {
        let result: ActionResult<T>;
        try {
          result = await action();
        } catch {
          toast.error(NETWORK_MESSAGE);
          return;
        }
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        if (options.success) toast.success(options.success);
        options.onSuccess?.(result.data);
        router.refresh();
      });
    },
    [router],
  );

  return { run, pending };
}
