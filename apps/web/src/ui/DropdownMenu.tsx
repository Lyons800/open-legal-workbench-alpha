// Adapted from shadcn/ui (MIT), c257f688cf4de7ec10cc1be84cad29cd4631182c.
// See SHADCN-LICENSE.txt. No portal: content belongs to its authorization owner.
import type { ComponentProps } from 'react';
import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';

/** Nonmodal menus keep native page navigation and avoid runtime-injected scroll-lock
 * styles, which the application's strict built CSP deliberately refuses. */
export function DropdownMenu({
  modal = false,
  ...props
}: ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root {...props} modal={modal} />;
}
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;

export function DropdownMenuContent({
  className = '',
  sideOffset = 8,
  collisionPadding = 12,
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Content
      {...props}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      data-slot="dropdown-menu-content"
      className={`ui-menu ${className}`}
    />
  );
}

export function DropdownMenuItem({
  className = '',
  ...props
}: ComponentProps<typeof MenuPrimitive.Item>) {
  return <MenuPrimitive.Item {...props} className={`ui-menu-item ${className}`} />;
}

export function DropdownMenuLabel({
  className = '',
  ...props
}: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label {...props} className={`ui-menu-label ${className}`} />;
}

export function DropdownMenuSeparator({
  className = '',
  ...props
}: ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator {...props} className={`ui-menu-separator ${className}`} />;
}
