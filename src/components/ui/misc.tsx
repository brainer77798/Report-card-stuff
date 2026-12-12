import * as React from 'react';
import {
  Progress as ProgressPrimitive,
  Separator as SeparatorPrimitive,
  Switch as SwitchPrimitive,
} from 'radix-ui';
import { cn, initials } from '@/lib/utils';

export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div aria-hidden className={cn('bg-muted animate-pulse rounded-lg', className)} {...props} />
  );
}

export function Separator({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      className={cn(
        'bg-border shrink-0',
        orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
        className,
      )}
      {...props}
    />
  );
}

export function Progress({
  value = 0,
  className,
  label,
}: {
  value?: number;
  className?: string;
  label?: string;
}) {
  return (
    <ProgressPrimitive.Root
      value={value}
      aria-label={label}
      className={cn('bg-muted relative h-2 w-full overflow-hidden rounded-full', className)}
    >
      <ProgressPrimitive.Indicator
        className="bg-primary h-full rounded-full transition-all"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </ProgressPrimitive.Root>
  );
}

export function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        'peer bg-input focus-visible:ring-ring focus-visible:ring-offset-background data-[state=checked]:bg-primary inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0" />
    </SwitchPrimitive.Root>
  );
}

export function Avatar({
  name,
  src,
  className,
  size = 36,
}: {
  name?: string | null;
  src?: string | null;
  className?: string;
  size?: number;
}) {
  return (
    <span
      className={cn(
        'bg-accent text-accent-foreground inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
      role="img"
      aria-label={name ?? 'User'}
    >
      {src ? (
        // Avatars are arbitrary user-supplied URLs, so next/image would need an open host allow-list.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'border-input focus-visible:ring-ring size-4 rounded accent-[var(--primary)] focus-visible:ring-2',
        className,
      )}
      {...props}
    />
  );
}
