'use client';
import { useEffect, useId, useRef } from 'react';

/** Modal built on <dialog>, which handles focus trapping and Escape. */
export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl bg-surface p-6 text-ink shadow-[var(--pop-shadow)]"
    >
      <h2 id={titleId} className="mb-2 text-xl font-semibold break-words">{title}</h2>
      {children}
    </dialog>
  );
}
