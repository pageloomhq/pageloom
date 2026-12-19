import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const alertVariants = cva('rounded-md border px-3 py-2 text-sm', {
  variants: {
    variant: {
      info: 'bg-surface-muted text-fg',
      danger: 'border-danger text-danger',
      success: 'border-success text-fg',
      warning: 'border-warning text-fg',
    },
  },
  defaultVariants: { variant: 'info' },
});

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

/** A message in the page; `danger` ones are announced (role="alert"). */
export function Alert({ className, variant, ...props }: AlertProps) {
  return (
    <div
      role={variant === 'danger' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}
