import { type ComponentProps, useRef } from 'react';
import { cn } from '../lib/cn';
import { useScrollStop } from '../lib/use-scroll-stop';

export function Table({ className, ...props }: ComponentProps<'table'>) {
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      tabIndex={useScrollStop(box)}
      className="w-full overflow-x-auto rounded-lg border bg-surface shadow-sm"
    >
      <table className={cn('w-full caption-bottom text-base', className)} {...props} />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('bg-panel [&_tr]:border-b', className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      className={cn(
        'border-b transition-colors duration-(--pl-duration-fast) hover:bg-panel',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      className={cn(
        'h-10 px-4 text-start align-middle text-sm font-medium text-fg-muted',
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-4 py-2.5 align-middle', className)} {...props} />;
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return <caption className={cn('py-2 text-sm text-fg-muted', className)} {...props} />;
}
