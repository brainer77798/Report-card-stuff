'use client';
import * as React from 'react';
import { cn } from '@/lib/utils';

interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  label?: string;
}

/**
 * Six boxes drawn over one real input. Typed digits at any speed, paste and browser or OS autofill all go into
 * that one field, so no keystroke can be lost between boxes. (Six separate inputs dropped digits when the keys
 * arrived in a burst, because focus moved before the value had updated.) The boxes are a display only.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled,
  invalid,
  autoFocus,
  label = 'Verification code',
}: OtpInputProps) {
  const [focused, setFocused] = React.useState(false);
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');
  // The box that shows the caret: the next empty one, or the last one when the code is full.
  const caret = Math.min(value.length, length - 1);

  // Keeps the value to digits only, at most `length` of them, and reports a complete code once.
  function commit(raw: string) {
    const clean = raw.replace(/\D/g, '').slice(0, length);
    if (clean === value) return;
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  }

  return (
    <div role="group" aria-label={label} className="relative flex justify-center gap-2 sm:gap-3">
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoCorrect="off"
        spellCheck={false}
        maxLength={length}
        value={value}
        onChange={(e) => commit(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-label={`${label}, ${length} digits`}
        aria-invalid={invalid || undefined}
        className="peer absolute inset-0 size-full cursor-text caret-transparent opacity-0"
      />
      {digits.map((d, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={cn(
            'border-input bg-card flex size-11 items-center justify-center rounded-xl border text-xl font-semibold tabular-nums shadow-xs transition-colors sm:size-13',
            'peer-focus-visible:border-ring peer-focus-visible:ring-ring/30 peer-focus-visible:ring-2',
            disabled && 'opacity-60',
            invalid && 'border-destructive ring-destructive/20 ring-2',
          )}
        >
          {d}
          {focused && !disabled && i === caret && !d ? (
            <span className="bg-foreground/70 ml-0 h-6 w-px animate-pulse" />
          ) : null}
        </span>
      ))}
    </div>
  );
}
