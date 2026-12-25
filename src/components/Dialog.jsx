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
      className="panel m-auto w-[min(28rem,calc(100vw-2rem))] p-6 text-ink"
    >
      <h2 id={titleId} className="mb-2 text-xl font-bold break-words">{title}</h2>
      {children}
    </dialog>
  );
}
