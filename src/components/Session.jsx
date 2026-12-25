'use client';
import { useEffect, useRef, useState } from 'react';
import { FilePlus2, FolderPlus } from 'lucide-react';
import Dialog from './Dialog';
import TransferList from './TransferList';
import { readDrop, readFolderInput } from '@/utils/folders';

const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

function linkText({ status, mode }, name) {
  if (status === 'ended') return `${name} left. Save anything you still need below.`;
  if (status === 'away') return `${name} lost connection. Waiting for it to return.`;
  if (status === 'connecting') return 'Setting up an encrypted connection…';
  return mode === 'relay'
    ? 'Connected through our server. Files stay encrypted, but may move slower.'
    : 'Connected directly, device to device.';
}

export default function Session({ state, store }) {
  const { link, transfers, autoSave } = state;
  const name = state.peerName || 'The other device';
  const [confirming, setConfirming] = useState(false);
  const ended = link.status === 'ended';

  const leave = () => {
    if (store.isBusy() || store.hasUnsaved()) setConfirming(true);
    else store.leave();
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{name}</h1>
          <p role="status" className="mt-1 flex items-baseline gap-2.5 text-muted">
            <span
              aria-hidden="true"
              className={`size-2.5 shrink-0 rounded-full ${link.status === 'connected' ? 'bg-accent' : ended ? 'bg-line-strong' : 'bg-warn'}`}
            />
            {linkText(link, name)}
          </p>
        </div>
        <button className={`btn ${ended ? 'btn-primary' : 'btn-secondary'}`} onClick={leave}>
          {ended ? 'Connect again' : 'Disconnect'}
        </button>
      </div>

      <div className={`mt-7 grid grid-cols-1 items-start gap-5 ${ended ? '' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]'}`}>
        {!ended && (
          <div className="grid gap-5">
            <Picker store={store} name={name} />
            <div className="panel divide-y divide-line px-5">
              <label className="flex cursor-pointer items-center justify-between gap-4 py-4">
                <span>
                  <span className="block font-semibold">Save files automatically</span>
                  <span className="block text-[0.9375rem] text-muted">Received files go to your downloads folder.</span>
                </span>
                <input
                  type="checkbox" className="size-5 shrink-0 accent-accent"
                  checked={autoSave} onChange={(event) => store.setAutoSave(event.target.checked)}
                />
              </label>
              {link.checkCode && (
                <div className="flex items-center justify-between gap-4 py-4">
                  <p>
                    <span className="block font-semibold">Security number</span>
                    <span className="block text-[0.9375rem] text-muted">Should match the number on the other device.</span>
                  </p>
                  <p className="shrink-0 text-lg font-bold tabular-nums">{link.checkCode}</p>
                </div>
              )}
            </div>
          </div>
        )}
        <TransferList transfers={transfers} store={store} ended={ended} />
      </div>

      {confirming && (
        <Dialog title="Leave this session?" onClose={() => setConfirming(false)}>
          <p className="text-muted">
            {store.isBusy() ? 'Transfers in progress will stop. ' : ''}
            {store.hasUnsaved() ? 'Received files you haven’t saved will be removed.' : ''}
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Stay</button>
            <button className="btn btn-danger" onClick={store.leave}>Leave</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Picker({ store, name }) {
  const [dragging, setDragging] = useState(false);
  const files = useRef(null);
  const folder = useRef(null);
  const [folders, setFolders] = useState(false);

  useEffect(() => {
    // Phones report support for folder picking but do not offer it.
    setFolders('webkitdirectory' in HTMLInputElement.prototype && matchMedia('(pointer: fine)').matches);

    // The whole window accepts drops, so a near miss doesn't navigate away.
    let depth = 0;
    const enter = (event) => { if (hasFiles(event)) { depth += 1; setDragging(true); } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const over = (event) => { if (hasFiles(event)) event.preventDefault(); };
    const drop = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = readDrop(event.dataTransfer);
      store.sendFiles(dropped.files);
      store.sendFolders(dropped.folders);
    };
    const events = { dragenter: enter, dragleave: leave, dragover: over, drop };
    Object.entries(events).forEach(([type, handler]) => window.addEventListener(type, handler));
    return () => Object.entries(events).forEach(([type, handler]) => window.removeEventListener(type, handler));
  }, [store]);

  return (
    <section
      aria-label="Send files"
      className={`rounded-[10px] border-2 border-dashed p-6 transition-colors sm:px-8 sm:py-10 ${dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface'}`}
    >
      <h2 className="text-xl font-bold break-words">{dragging ? 'Drop to send' : `Send to ${name}`}</h2>
      <p className="mt-1 text-muted">
        <span className="hidden pointer-fine:inline">Drag files or folders anywhere on this page, or choose them.</span>
        <span className="pointer-fine:hidden">Choose photos, videos or any other files.</span>
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button className="btn btn-primary" onClick={() => files.current.click()}><FilePlus2 size={18} />Choose files</button>
        {folders && (
          <button className="btn btn-secondary" onClick={() => folder.current.click()}><FolderPlus size={18} />Choose folder</button>
        )}
      </div>
      <input
        ref={files} type="file" multiple hidden aria-label="Files to send"
        onChange={(event) => { store.sendFiles(Array.from(event.target.files)); event.target.value = ''; }}
      />
      <input
        ref={folder} type="file" hidden webkitdirectory="" aria-label="Folder to send"
        onChange={(event) => { store.sendFolders(readFolderInput(Array.from(event.target.files))); event.target.value = ''; }}
      />
    </section>
  );
}
