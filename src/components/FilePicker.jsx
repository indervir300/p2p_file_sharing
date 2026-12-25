'use client';
import { useEffect, useRef, useState } from 'react';
import { readDrop, readFolderInput } from '@/utils/folders';

const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

/** The whole window accepts drops, so a near miss doesn't navigate away. */
export function usePageDrop(onAdd) {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const handlers = {
      dragenter: (event) => { if (hasFiles(event)) { depth += 1; setDragging(true); } },
      dragleave: () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false); },
      dragover: (event) => { if (hasFiles(event)) event.preventDefault(); },
      drop: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        depth = 0;
        setDragging(false);
        onAdd(readDrop(event.dataTransfer));
      },
    };
    const entries = Object.entries(handlers);
    entries.forEach(([type, handler]) => window.addEventListener(type, handler));
    return () => entries.forEach(([type, handler]) => window.removeEventListener(type, handler));
  }, [onAdd]);
  return dragging;
}

export function PickButtons({ onAdd, primary = false, className = '' }) {
  const files = useRef(null);
  const folder = useRef(null);
  const [folders, setFolders] = useState(false);

  // Phones report support for folder picking but do not offer it.
  useEffect(() => {
    setFolders('webkitdirectory' in HTMLInputElement.prototype && matchMedia('(pointer: fine)').matches);
  }, []);

  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      <button type="button" className={`btn ${primary ? 'btn-primary' : 'btn-default'}`} onClick={() => files.current.click()}>Choose files</button>
      {folders && <button type="button" className="btn btn-default" onClick={() => folder.current.click()}>Choose folder</button>}
      <input
        ref={files} type="file" multiple hidden aria-label="Files to send"
        onChange={(event) => { onAdd({ files: Array.from(event.target.files) }); event.target.value = ''; }}
      />
      <input
        ref={folder} type="file" hidden webkitdirectory="" aria-label="Folder to send"
        onChange={(event) => { onAdd({ folders: readFolderInput(Array.from(event.target.files)) }); event.target.value = ''; }}
      />
    </div>
  );
}
