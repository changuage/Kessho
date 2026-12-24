import React from 'react';

export function SliderContextControl({ config, label }: { config: React.ReactNode; label: string }) {
  const [open, setOpen] = React.useState(false);
  const panel = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    if (open) panel.current?.showModal();
  }, [open]);
  return <span className="sl-slider-context">
    <button type="button" className="sl-slider-context-button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} title={label} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(true); }}>
      <svg className="sl-slider-context-icon" viewBox="0 0 16 16" focusable="false" aria-hidden="true">
        <path d="M2 4h12M2 8h12M2 12h12" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
        <circle cx="6" cy="4" r="1.45" fill="currentColor" /><circle cx="10" cy="8" r="1.45" fill="currentColor" /><circle cx="5" cy="12" r="1.45" fill="currentColor" />
      </svg>
    </button>
    {open && <dialog ref={panel} className="sl-slider-context-panel" aria-label={label}
      onClose={() => setOpen(false)} onDoubleClick={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        if (event.target !== panel.current) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
          event.currentTarget.close();
      }}>
      <button type="button" className="sl-slider-context-close" onClick={() => panel.current?.close()}>Done</button>
      {config}
    </dialog>}
  </span>;
}
