// Adapted from shadcn/ui (MIT), c257f688cf4de7ec10cc1be84cad29cd4631182c.
// See SHADCN-LICENSE.txt. Keep content inside its authorized Activity owner.
import type { ComponentProps } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

/** Radix positions this inline content with fixed coordinates. No body portal can
 * outlive a hidden, revalidating or revoked workspace. Owners control open state. */
export function PopoverContent({
  className = '',
  align = 'start',
  sideOffset = 8,
  collisionPadding = 12,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Content
      {...props}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      data-slot="popover-content"
      className={`ui-popover ${className}`}
    />
  );
}
