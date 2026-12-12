'use client';
import * as React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { passwordStrength } from '@/lib/validations/common';
import { cn } from '@/lib/utils';

export function PasswordInput({
  className,
  ...props
}: Omit<React.ComponentProps<'input'>, 'type'>) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input
        type={show ? 'text' : 'password'}
        className={cn('pr-10', className)}
        autoCapitalize="none"
        spellCheck={false}
        {...props}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg transition-colors focus-visible:ring-2"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

const COLORS = ['bg-destructive', 'bg-destructive', 'bg-warning', 'bg-success/80', 'bg-success'];

export function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const s = passwordStrength(password);
  return (
    <div className="grid gap-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              'bg-muted h-1.5 flex-1 rounded-full transition-colors',
              s.score > i && COLORS[s.score],
            )}
          />
        ))}
      </div>
      <p className="text-muted-foreground text-xs">
        Strength: <span className="text-foreground font-medium">{s.label}</span>
        {s.hints[0] && <span> · {s.hints[0]}</span>}
      </p>
    </div>
  );
}
