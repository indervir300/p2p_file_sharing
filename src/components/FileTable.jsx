'use client';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { formatEta, formatSize, formatSpeed } from '@/utils/format';
import { FileIcon } from './icons';

const FILTERS = [['all', 'All files'], ['in', 'Received'], ['out', 'Sent']];
const OPEN = ['zipping', 'queued', 'active'];
const matches = (filter) => (t) => filter === 'all' || t.direction === filter;

export default function FileTable({ transfers, store, ended }) {
  const [filter, setFilter] = useState('all');
  const unsaved = transfers.filter((t) => t.direction === 'in' && t.blob && !t.saved);
  const shown = transfers.filter(matches(filter));
  // Work in progress first in sending order, then newest finished.
  const rows = [
    ...shown.filter((t) => OPEN.includes(t.status)),
    ...shown.filter((t) => !OPEN.includes(t.status)).sort((a, b) => b.at - a.at),
  ];

  return (
    <section className="card overflow-hidden" aria-label="Files">
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line bg-strip px-2">
        <div className="flex" role="group" aria-label="Filter files">
          {FILTERS.map(([id, label]) => (
            <button key={id} className="tab" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}<span className="count max-sm:hidden">{transfers.filter(matches(id)).length}</span>
            </button>
          ))}
        </div>
        {unsaved.length > 1 && (
          <button className="btn btn-primary my-1.5 mr-2 max-sm:mx-2 max-sm:mb-3 max-sm:w-full" onClick={store.saveAll}><Download size={16} />Save all {unsaved.length}</button>
        )}
      </div>
      {rows.length ? (
        <ul className="divide-y divide-line-soft">{rows.map((item) => <Row key={item.id} item={item} store={store} onlyUnsaved={unsaved.length === 1} />)}</ul>
      ) : (
        <p className="px-5 py-12 text-center text-muted">
          {ended ? 'No files were exchanged.' : filter === 'in' ? 'Nothing received yet.' : filter === 'out' ? 'Nothing sent yet.' : 'Files you send and receive will show here.'}
        </p>
      )}
    </section>
  );
}

function describe({ status, direction, size, transferred, speed, saved, blob }) {
  const incoming = direction === 'in';
  switch (status) {
    case 'zipping': return 'Zipping folder';
    case 'queued': return 'Waiting';
    case 'active': {
      const eta = speed > 0 ? formatEta((size - transferred) / speed) : '';
      return [speed > 0 && formatSpeed(speed), eta && `${eta} left`].filter(Boolean).join(', ') || 'Starting';
    }
    case 'done':
      if (!incoming) return 'Delivered';
      return !blob ? 'No longer available' : saved ? 'Saved' : 'Ready to save';
    case 'canceled': return 'Canceled';
    default: return incoming ? 'Failed. Ask for it again.' : 'Failed. Send it again.';
  }
}

function Row({ item, store, onlyUnsaved }) {
  const { status, direction, name, mime, size, transferred, blob, saved } = item;
  const incoming = direction === 'in';
  const Arrow = incoming ? ArrowDown : ArrowUp;
  const active = status === 'active';
  const percent = size ? Math.min(100, Math.floor((transferred / size) * 100)) : 0;
  const tone = status === 'failed' ? 'text-danger' : status === 'done' && !incoming ? 'text-ok' : 'text-muted';

  return (
    <li className="flex min-h-15 items-center gap-3 px-4 py-2 hover:bg-hover">
      {blob && mime?.startsWith('image/')
        ? <Thumbnail blob={blob} />
        : <span className="flex size-9 shrink-0 items-center justify-center"><FileIcon name={name} mime={mime} size={22} /></span>}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold" title={name}>{name}</p>
        <p className={`flex items-center gap-1 ${tone}`}>
          <Arrow size={14} className="shrink-0" aria-hidden="true" />
          <span className="sr-only">{incoming ? 'Received.' : 'Sent.'}</span>
          <span className="truncate tabular-nums">{describe(item)}<span className="sm:hidden">{!active && status !== 'zipping' && `, ${formatSize(size)}`}</span></span>
        </p>
        {active && (
          <div className="mt-1.5 mb-1 h-1.5 overflow-hidden rounded-full bg-chip" role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      {active && <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{percent}%</span>}
      <span className="w-20 shrink-0 text-right text-muted tabular-nums max-sm:hidden">{status === 'zipping' ? '' : formatSize(size)}</span>
      <div className="flex shrink-0 justify-end sm:w-28">
        {OPEN.includes(status) && <button className="icon-btn" onClick={() => store.cancelTransfer(item.id)} aria-label={`Cancel ${name}`}><X size={18} /></button>}
        {incoming && blob && (
          <button className={`btn ${!saved && onlyUnsaved ? 'btn-primary' : 'btn-default'}`} onClick={() => store.save(item.id)} aria-label={`Save ${name}`}>
            {saved ? 'Save again' : 'Save'}
          </button>
        )}
      </div>
    </li>
  );
}

function Thumbnail({ blob }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="size-9 shrink-0 rounded-md border border-line object-cover" /> : <span className="size-9 shrink-0" />;
}
