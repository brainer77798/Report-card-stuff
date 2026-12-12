import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden>
      <defs>
        <linearGradient id="gp-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#312e81" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#gp-g)" />
      <path d="M8 21.5 16 8l8 13.5-8-3.6-8 3.6Z" fill="#fff" fillOpacity=".95" />
      <path d="m16 8 .01 9.9L24 21.5 16 8Z" fill="#c7d2fe" />
    </svg>
  );
}

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span
      className={cn('inline-flex items-center gap-2.5 font-semibold tracking-tight', className)}
    >
      <LogoMark />
      <span className={cn('text-lg', inverted ? 'text-white' : 'text-foreground')}>GradePilot</span>
    </span>
  );
}
