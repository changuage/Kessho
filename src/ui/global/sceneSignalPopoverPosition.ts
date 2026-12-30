export type SceneSignalPopoverPoint = {
  x: number;
  y: number;
  placement: 'top' | 'bottom';
  width: number;
  maxHeight: number;
};
type Anchor = { left: number; top: number; right: number; bottom: number; width: number };
type Viewport = { left: number; top: number; width: number; height: number };

/** Coordinates are layout-viewport CSS pixels, with visible viewport offsets for keyboard/zoom. */
export function placeSceneSignalPopover(anchor: Anchor, view: Viewport,
  preferredWidth = 238, margin = 12, gap = 12): SceneSignalPopoverPoint | null {
  const right = view.left + view.width;
  const bottom = view.top + view.height;
  if (anchor.right <= view.left || anchor.left >= right || anchor.bottom <= view.top || anchor.top >= bottom)
    return null;
  const width = Math.min(preferredWidth, view.width - 2 * margin);
  const above = Math.max(0, anchor.top - view.top - margin - gap);
  const below = Math.max(0, bottom - anchor.bottom - margin - gap);
  const placement = above >= below ? 'top' : 'bottom';
  const maxHeight = Math.floor(Math.max(above, below));
  if (width <= 0 || maxHeight < 44) return null;
  const x = Math.min(right - margin - width / 2,
    Math.max(view.left + margin + width / 2, anchor.left + anchor.width / 2));
  return { x, y: placement === 'top' ? anchor.top : anchor.bottom, placement, width, maxHeight };
}
