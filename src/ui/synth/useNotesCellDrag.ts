import { useRef, useState, type PointerEvent } from 'react';
import type { NotesCell } from '../sequencer/synthSequenceVariations';

export type NotesDrag = { from: number; to: number; range: boolean };
type Press = Omit<NotesDrag, 'to'> & {
  id: number; x: number; y: number; moved: boolean; cells: readonly NotesCell[];
};

function targetAt(event: PointerEvent<HTMLButtonElement>) {
  const button = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('.notes-cell');
  return button && !button.disabled && button.parentElement === event.currentTarget.parentElement
    ? Number(button.dataset.cell) : -1;
}

/** Keep pointer movement local to the lane. Commit once on release so
 * cancelled touches, vertical scrolling and crossing other cells are inert. */
export function useNotesCellDrag(
  cells: readonly NotesCell[], multiple: boolean, disabled: boolean,
  commit: (drag: NotesDrag) => void,
) {
  const pointer = useRef<Press | null>(null);
  const skipClick = useRef(false);
  const [preview, setPreview] = useState<NotesDrag | null>(null);

  function cancel() {
    pointer.current = null;
    setPreview(null);
  }

  function handlers(from: number) {
    const canDrag = multiple || (cells[from] && cells[from].kind !== 'rest');
    return {
      'data-cell': from,
      'data-copyable': canDrag && !multiple && !disabled || undefined,
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!event.isPrimary || event.button !== 0) return;
        skipClick.current = false;
        if (disabled || (!canDrag && !event.shiftKey)) return;
        pointer.current = { from, range: multiple || event.shiftKey, id: event.pointerId,
          x: event.clientX, y: event.clientY, moved: false, cells };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const press = pointer.current;
        if (!press || press.id !== event.pointerId) return;
        if (disabled || press.cells !== cells) return cancel();
        if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 8) return;
        press.moved = true;
        skipClick.current = true;
        const to = targetAt(event);
        if (to < 0 || from === to) {
          if (preview) setPreview(null);
        } else if (preview?.to !== to) setPreview({ from, to, range: press.range });
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const press = pointer.current;
        if (!press || press.id !== event.pointerId) return;
        cancel();
        if (!press.moved || disabled || press.cells !== cells) return;
        const to = targetAt(event);
        if (to < 0 || to === from) return;
        commit({ from, to, range: press.range });
        const target = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-cell="'+to+'"]');
        target?.focus({ preventScroll: true });
      },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
        if (pointer.current?.id === event.pointerId) cancel();
      },
    };
  }
  return { preview, handlers, skipClick, cancel };
}
