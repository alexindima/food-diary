import { createHash } from 'node:crypto';
import { stat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// The caller holds the writer lock. A retry starts a new transaction and
// validates its own complete snapshot, never the prior build's output.
export async function buildStableSnapshot(build, snapshot, signal) {
  try {
    return await build();
  } catch (error) {
    if (error.code !== 'WIKI_SNAPSHOT_CHANGED' || error.rollbackError || !error.fingerprint) throw error;
    await delay(200, undefined, { signal });
    if (snapshot().fingerprint !== error.fingerprint) throw error;
    signal.throwIfAborted();
    return await build();
  }
}

export function frontendResourceKind(path) {
  if (!path.startsWith('FoodDiary.Web.Client/')) return null;
  if (path.endsWith('.scss')) return 'scss';
  if (path.endsWith('.mts')) return 'typescript';
  // en.json and ru.json duplicate the split dictionaries. Only index the editable sources.
  if (/^FoodDiary\.Web\.Client\/assets\/i18n\/(?:en|ru)\/[^/]+\.json$/.test(path)) return 'localization';
  return null;
}

// Keep presentation vocabulary in FTS only. Selectors and translation keys
// must not become references to similarly named code symbols or config keys.
export function frontendResourceTerms(kind, text) {
  const styles = kind === 'scss';
  const pattern = styles ? /[.&]([a-zA-Z_-][\w-]{1,95})(?![\w-])/g : /"([a-zA-Z_][\w.:-]{0,95})"\s*:/g;
  const terms = new Set();
  for (const match of text.matchAll(pattern)) {
    terms.add(match[1]);
    if (terms.size >= (styles ? 256 : 4096)) break;
  }
  return [...terms].join(' ');
}

// Read independently, but publish in Git inventory order: that order also
// determines database ids and extraction batches. All state belongs to this pass.
export async function collectGraphInputs({
  repositoryRoot, paths, previousFiles, dirtyPaths, force = false,
  skipRead = () => false, concurrency = 8, fileSystem = { stat, readFile },
}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Graph input concurrency must be positive.');
  const inventory = [...new Set(paths)];
  const records = new Array(inventory.length);
  let next = 0;
  let failed = false;
  let failure;
  const workers = Array.from({ length: Math.min(concurrency, inventory.length) }, async () => {
    while (!failed) {
      const index = next++;
      if (index >= inventory.length) return;
      const path = inventory[index];
      const absolutePath = resolve(repositoryRoot, path);
      try {
        let fileStat;
        try { fileStat = await fileSystem.stat(absolutePath); } catch (error) {
          if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
          throw error;
        }
        const record = { path, scanned: 0, unchanged: 0, verifiedDirtyFiles: 0 };
        records[index] = record;
        if (skipRead(path)) continue;
        const prior = previousFiles.get(path);
        const metadataMatches = prior && prior.size === fileStat.size && Math.abs(prior.mtime_ms - fileStat.mtimeMs) < 0.001;
        if (!force && metadataMatches && !dirtyPaths.has(path)) {
          record.unchanged = 1;
          continue;
        }
        const text = await fileSystem.readFile(absolutePath, 'utf8');
        const contentHash = createHash('sha256').update(text).digest('hex');
        if (dirtyPaths.has(path)) record.verifiedDirtyFiles = 1;
        if (!force && prior && prior.content_hash === contentHash) {
          record.unchanged = 1;
          if (!metadataMatches) {
            record.scanned = 1;
            record.candidate = { path, stat: fileStat, prior, text: null, contentHash, metadataOnly: true };
          }
          continue;
        }
        record.scanned = 1;
        record.candidate = { path, stat: fileStat, prior, text, contentHash, metadataOnly: false };
      } catch (error) {
        if (!failed) { failed = true; failure = error; }
      }
    }
  });
  // Drain already dispatched reads before returning or rejecting. The writer
  // retains its lock until every worker settles, including on input failures.
  await Promise.all(workers);
  if (failed) throw failure;
  const present = records.filter(Boolean);
  return {
    knownPaths: new Set(present.map(record => record.path)),
    candidates: present.flatMap(record => record.candidate ? [record.candidate] : []),
    scanned: present.reduce((total, record) => total + record.scanned, 0),
    unchanged: present.reduce((total, record) => total + record.unchanged, 0),
    verifiedDirtyFiles: present.reduce((total, record) => total + record.verifiedDirtyFiles, 0),
  };
}
