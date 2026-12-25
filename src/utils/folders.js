/** Split a drop into plain files and folders. Must run inside the drop event. */
export function readDrop(dataTransfer) {
  const files = [];
  const folders = [];
  const items = Array.from(dataTransfer.items || []).filter((item) => item.kind === 'file');
  if (!items.length) return { files: Array.from(dataTransfer.files || []), folders };
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) {
      folders.push({ name: entry.name, load: () => readDirectory(entry) });
    } else {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return { files, folders };
}

/** Group the flat list from <input webkitdirectory> by its top folder. */
export function readFolderInput(fileList) {
  const groups = new Map();
  for (const file of fileList) {
    const [top, ...rest] = (file.webkitRelativePath || file.name).split('/');
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top).push({ path: rest.join('/') || file.name, file });
  }
  return [...groups].map(([name, entries]) => ({ name, load: async () => entries }));
}

async function readDirectory(directory, base = '') {
  const reader = directory.createReader();
  const entries = [];
  // readEntries returns at most 100 entries per call.
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    entries.push(...batch);
  }
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory) return readDirectory(entry, path);
    return [{ path, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) }];
  }));
  return nested.flat();
}

export async function zipFolder({ name, load }) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const { path, file } of await load()) zip.file(path, file);
  const blob = await zip.generateAsync({
    type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 }, streamFiles: true,
  });
  return new File([blob], `${name}.zip`, { type: 'application/zip' });
}
