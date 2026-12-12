'use client';
import * as React from 'react';
import { useForm, type DefaultValues, type FieldValues, type Path } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import type { z } from 'zod';
import type { ActionResult } from '@/lib/action';

interface Options<S extends z.ZodType<FieldValues, FieldValues>, R> {
  schema: S;
  defaultValues: DefaultValues<z.input<S>>;
  action: (values: z.output<S>) => Promise<ActionResult<R>>;
  onSuccess?: (data: R, values: z.output<S>) => void;
  onFailure?: (result: Extract<ActionResult<R>, { ok: false }>) => void;
  successMessage?: string;
  resetOnSuccess?: boolean;
}

/**
 * react-hook-form + zod on the client for instant feedback; the server action re-validates with the same schema.
 * Server field errors are mapped back onto the form, other failures are shown as `formError`.
 */
export function useServerForm<S extends z.ZodType<FieldValues, FieldValues>, R = undefined>(
  opts: Options<S, R>,
) {
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(opts.schema) as never,
    defaultValues: opts.defaultValues,
    mode: 'onTouched',
  });
  const [pending, startTransition] = React.useTransition();
  const [formError, setFormError] = React.useState<string | null>(null);

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      let result: ActionResult<R>;
      try {
        result = await opts.action(values);
      } catch {
        setFormError('We could not reach the server. Check your connection and try again.');
        return;
      }
      if (result.ok) {
        if (opts.successMessage) toast.success(opts.successMessage);
        if (opts.resetOnSuccess) form.reset();
        opts.onSuccess?.(result.data, values);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name !== '_') form.setError(name as Path<z.input<S>>, { message });
      }
      setFormError(result.error);
      opts.onFailure?.(result);
    });
  });

  return { form, onSubmit, pending, formError, setFormError };
}
