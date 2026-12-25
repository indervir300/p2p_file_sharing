'use client';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { formatEta, formatSize, formatSpeed } from '@/utils/format';

const FILTERS = [['all', 'All'], ['in', 'Received'], ['out', 'Sent']];
const OPEN = ['zipping', 'queued', 'active'];

export default function TransferList({ transfers, store, ended }) {
  const [filter, setFilter] = useState('all');
  const unsaved = transfers.filter((t) => t.direction === 'in' && t.blob && !t.saved);
  const shown = transfers.filter((t) => filter === 'all' || t.direction === filter);
  // Work in progress first in sending order, then newest finished.
  const rows = [
    ...shown.filter((t) => OPEN.includes(t.status)),
    ...shown.filter((t) => !OPEN.includes(t.status)).sort((a, b) => b.at - a.at),
  ];

  return (
    <section className="panel overflow-hidden" aria-labelledby="files-title">
      <div className="flex min-h-17 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-3">
        <h2 id="files-title" className="text-xl font-bold">Files</h2>
        <div className="flex flex-wrap items-center gap-3">
          {unsaved.length > 1 && (
            <button className="btn btn-primary btn-small" onClick={store.saveAll}>Save all ({unsaved.length})</button>
          )}
          {transfers.length > 0 && (
            <div className="flex rounded-[7px] bg-sunken p-0.5" role="group" aria-label="Filter files">
              {FILTERS.map(([id, label]) => (
                <button
                  key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}
                  className={`min-h-9 rounded-md px-3 text-sm font-semibold ${filter === id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {rows.length ? (
        <ul className="divide-y divide-line">{rows.map((item) => <Row key={item.id} item={item} store={store} />)}</ul>
      ) : (
        <p className="px-5 py-10 text-center text-muted">
          {ended ? 'No files were exchanged.' : transfers.length ? 'Nothing here yet.' : 'Files you send and receive will be listed here.'}
        </p>
      )}
    </section>
  );
}

function describe({ status, direction, size, transferred, speed, saved, blob }) {
  switch (status) {
    case 'zipping': return 'Zipping folder…';
    case 'queued': return `${formatSize(size)}, waiting`;
    case 'active': {
      const eta = speed > 0 ? formatEta((size - transferred) / speed) : '';
      return [`${formatSize(transferred)} of ${formatSize(size)}`, speed > 0 && formatSpeed(speed), eta && `${eta} left`]
        .filter(Boolean).join(', ');
    }
    case 'done':
      if (direction === 'out') return `${formatSize(size)}, delivered`;
      if (!blob) return `${formatSize(size)}, no longer available`;
      return `${formatSize(size)}, ${saved ? 'saved' : 'ready to save'}`;
    case 'canceled': return 'Canceled';
    default: return direction === 'out' ? 'Failed. Send it again to retry.' : 'Failed. Ask for it to be sent again.';
  }
}

function Row({ item, store }) {
  const { status, direction, name, size, transferred, blob, saved } = item;
  const incoming = direction === 'in';
  const Arrow = incoming ? ArrowDown : ArrowUp;
  const percent = size ? Math.min(100, Math.floor((transferred / size) * 100)) : 0;

  return (
    <li className="px-5 py-3.5">
      <div className="flex min-h-11 items-center gap-3.5">
        {blob && item.mime?.startsWith('image/')
          ? <Thumbnail blob={blob} />
          : (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-sunken text-muted">
              <Arrow size={18} aria-hidden="true" />
            </span>
          )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={name}>
            <span className="sr-only">{incoming ? 'Received: ' : 'Sent: '}</span>{name}
          </p>
          <p className={`text-[0.9375rem] ${status === 'active' ? 'tabular-nums' : ''} ${status === 'failed' ? 'text-danger' : 'text-muted'}`}>{describe(item)}</p>
        </div>
        {status === 'active' && <span className="font-semibold tabular-nums">{percent}%</span>}
        {OPEN.includes(status) && (
          <button className="btn-icon" onClick={() => store.cancelTransfer(item.id)} aria-label={`Cancel ${name}`}><X size={18} /></button>
        )}
        {incoming && blob && (
          <button className={`btn btn-small ${saved ? 'btn-secondary' : 'btn-primary'}`} onClick={() => store.save(item.id)} aria-label={`Save ${name}`}>
            <Download size={16} />{saved ? 'Save again' : 'Save'}
          </button>
        )}
      </div>
      {status === 'active' && (
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-sm bg-sunken"
          role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
        >
          <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${percent}%` }} />
        </div>
      )}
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
  return url ? <img src={url} alt="" className="size-10 shrink-0 rounded-md bg-sunken object-cover" /> : <span className="size-10 shrink-0" />;
}
