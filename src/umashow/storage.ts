// The desktop archive handlers use synchronous file operations. Keep a mirror
// in the WebView and persist append-only packet logs in separate IndexedDB rows.
import path from 'path';

type Entry = { file: string; mtimeMs: number; text: string; part: number };
const files = new Map<string, Entry>();
const dirs = new Set<string>();
let db: IDBDatabase;

function mkdirSync(dir: string) {
  for (let d = dir; !dirs.has(d); d = path.dirname(d)) dirs.add(d);
}

export async function openArchives() {
  return new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('umashow.archives', 1);
    open.onupgradeneeded = () =>
      open.result.createObjectStore('entries', { keyPath: ['file', 'part'] });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      db = open.result;
      db.onabort = () => window.dispatchEvent(new Event('archive-error'));
      const request = db
        .transaction('entries')
        .objectStore('entries')
        .openCursor();
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve();
        const entry = cursor.value as Entry;
        mkdirSync(path.dirname(entry.file));
        if (entry.part)
          entry.text = (files.get(entry.file)?.text ?? '') + entry.text;
        files.set(entry.file, entry);
        cursor.continue();
      };
    };
  });
}

function writable() {
  return db.transaction('entries', 'readwrite').objectStore('entries');
}

function statSync(file: string) {
  const entry = files.get(file);
  if (!entry) throw new Error('记录不存在 ' + file);
  return entry;
}

function unlinkSync(file: string, store = writable()) {
  files.delete(file);
  store.delete(IDBKeyRange.bound([file, 0], [file, Number.MAX_SAFE_INTEGER]));
}

function writeFileSync(file: string, text: string) {
  const store = writable();
  if (files.has(file)) unlinkSync(file, store);
  const entry = { file, text, mtimeMs: Date.now(), part: 0 };
  store.put(entry);
  files.set(file, entry);
}

function appendFileSync(file: string, text: string) {
  const last = files.get(file);
  if (!last) return writeFileSync(file, text);
  const entry = { file, text, mtimeMs: Date.now(), part: last.part + 1 };
  writable().put(entry);
  files.set(file, { ...entry, text: last.text + text });
}

export default {
  existsSync: (file: string) => dirs.has(file) || files.has(file),
  readFileSync: (file: string) => statSync(file).text,
  writeFileSync,
  appendFileSync,
  unlinkSync,
  mkdirSync,
  statSync,
  readdirSync: (dir: string) =>
    Array.from(files.keys())
      .filter((file) => path.dirname(file) === dir)
      .map((file) => path.basename(file)),
  renameSync(file: string, target: string) {
    writeFileSync(target, statSync(file).text);
    unlinkSync(file);
  },
  rmSync(dir: string) {
    files.forEach((_, file) => {
      if (file === dir || file.startsWith(dir + '/')) unlinkSync(file);
    });
    dirs.delete(dir);
  },
};
