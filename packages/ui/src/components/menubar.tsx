// Its own entry, '@pageloom/ui/menubar': only the editor has menus, and the first load stays small.
import { Check } from 'lucide-react';
import { Menubar as MenubarPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export const MenubarMenu = MenubarPrimitive.Menu;

export function Menubar({ className, ...props }: ComponentProps<typeof MenubarPrimitive.Root>) {
  return <MenubarPrimitive.Root className={cn('flex items-center', className)} {...props} />;
}

export function MenubarTrigger({
  className,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Trigger>) {
  return (
    <MenubarPrimitive.Trigger
      className={cn(
        'inline-flex h-6 select-none items-center rounded-sm px-2 text-sm text-fg-muted transition-colors duration-(--pl-duration-fast) hover:bg-surface-muted hover:text-fg data-[state=open]:bg-surface-muted data-[state=open]:text-fg',
        className,
      )}
      {...props}
    />
  );
}

export function MenubarContent({
  className,
  align = 'start',
  sideOffset = 4,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Content>) {
  return (
    <MenubarPrimitive.Portal>
      <MenubarPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'z-50 origin-(--radix-menubar-content-transform-origin) animate-pop max-h-(--radix-menubar-content-available-height) min-w-56 overflow-auto rounded-md border bg-surface p-1 text-fg shadow-md',
          className,
        )}
        {...props}
      />
    </MenubarPrimitive.Portal>
  );
}

const item =
  'relative flex cursor-default select-none items-center gap-2 rounded-sm py-1 ps-8 pe-2 text-base outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-surface-muted data-[disabled]:opacity-50 [&_svg]:size-4';

export function MenubarItem({ className, ...props }: ComponentProps<typeof MenubarPrimitive.Item>) {
  return <MenubarPrimitive.Item className={cn(item, className)} {...props} />;
}

export function MenubarCheckboxItem({
  className,
  children,
  ...props
}: ComponentProps<typeof MenubarPrimitive.CheckboxItem>) {
  return (
    <MenubarPrimitive.CheckboxItem className={cn(item, className)} {...props}>
      <MenubarPrimitive.ItemIndicator className="absolute start-2">
        <Check aria-hidden />
      </MenubarPrimitive.ItemIndicator>
      {children}
    </MenubarPrimitive.CheckboxItem>
  );
}

/** The keys that do the same as an item; shown only, the item's name stays its text. */
export function MenubarShortcut({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span aria-hidden className={cn('ms-auto ps-6 text-xs text-fg-muted', className)} {...props} />
  );
}

export function MenubarSeparator({
  className,
  ...props
}: ComponentProps<typeof MenubarPrimitive.Separator>) {
  return (
    <MenubarPrimitive.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />
  );
}
