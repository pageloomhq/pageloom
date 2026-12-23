import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

/** The browser's own select, styled: accessible and right on phones without extra code. */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className={cn('relative', className)}>
      <select
        data-slot="select"
        className="h-8 w-full appearance-none rounded-md border bg-surface pe-8 ps-2.5 text-base transition-[border-color] duration-(--pl-duration-fast) hover:border-fg-muted/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger"
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 end-2 size-4 -translate-y-1/2 text-fg-muted"
      />
    </div>
  );
}
