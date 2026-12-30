import { useLayoutEffect, useRef, type ReactNode, type CSSProperties } from 'react';

/** The native top layer keeps sheets out of clipped rack and slider containers. */
export function StudioDialog({ children, label, onClose, className = '', style }: {
  children: ReactNode; label: string; onClose: () => void; className?: string; style?: CSSProperties;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={'studio-dialog ' + className} style={style} aria-label={label}
    onCancel={event => {event.preventDefault(); onClose();}}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    {children}
  </dialog>;
}
