import * as React from 'react';
import { cn } from '@/lib/utils';

export function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="bg-card relative w-full overflow-x-auto rounded-xl border">
      <table className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}
export const TableHeader = ({ className, ...p }: React.ComponentProps<'thead'>) => (
  <thead className={cn('bg-muted/60 [&_tr]:border-b', className)} {...p} />
);
export const TableBody = ({ className, ...p }: React.ComponentProps<'tbody'>) => (
  <tbody className={cn('[&_tr:last-child]:border-0', className)} {...p} />
);
export const TableRow = ({ className, ...p }: React.ComponentProps<'tr'>) => (
  <tr className={cn('hover:bg-muted/40 border-b transition-colors', className)} {...p} />
);
export const TableHead = ({ className, ...p }: React.ComponentProps<'th'>) => (
  <th
    scope="col"
    className={cn(
      'text-muted-foreground h-10 px-3 text-left align-middle text-xs font-semibold tracking-wide whitespace-nowrap uppercase',
      className,
    )}
    {...p}
  />
);
export const TableCell = ({ className, ...p }: React.ComponentProps<'td'>) => (
  <td className={cn('px-3 py-2.5 align-middle', className)} {...p} />
);
