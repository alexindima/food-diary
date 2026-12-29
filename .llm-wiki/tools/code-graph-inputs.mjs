import { createHash } from 'node:crypto';
import { readFile as readFileCallback, readFileSync, stat as statFile, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

// Keep the asynchronous worker bound while using the lower-overhead stat
// binding for the thousands of metadata-only checks in a warm inventory.
const stat = promisify(statFile);
const readFile = promisify(readFileCallback);
const localFiles = { stat, readFile };

// Large Windows checkouts spend more time scheduling individual stat callbacks
// than reading metadata. Keep only size and full-precision mtime in Git order.
if (!isMainThread && workerData?.task === 'wiki-source-stats') {
  const { root, paths } = workerData;
  const data = new Float64Array(2 * paths.length);
  for (let i = 0; i < paths.length; i++) {
    try {
      const info = statSync(resolve(root, paths[i]));
      data[2 * i] = info.size;
      data[2 * i + 1] = info.mtimeMs;
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      data[2 * i] = -1;
    }
  }
  parentPort.postMessage(data, [data.buffer]);
}

export function inventoryThreads(count, force, platform = process.platform, env = process.env) {
  if (count < 8192 || force || platform !== 'win32' || env.CI || env.LLM_WIKI_SMOKE_MAX_CONCURRENCY ||
      env.LLM_WIKI_READ_ONLY_SOURCE_ROOT || availableParallelism() < 2) return 0;
  return Math.min(8, availableParallelism());
}

async function collectSourceStats(root, paths, concurrency) {
  const data = new Float64Array(2 * paths.length);
  const width = Math.ceil(paths.length / concurrency);
  const chunks = [];
  for (let start = 0; start < paths.length; start += width) {
    chunks.push(() => new Promise((accept, reject) => {
      const chunk = paths.slice(start, start + width);
      const worker = new Worker(new URL(import.meta.url), {
        // This entry is always a file, even when the caller uses --input-type.
        execArgv: [],
        workerData: { task: 'wiki-source-stats', root, paths: chunk },
      });
      let result, failure;
      worker.once('message', stats => { result = stats; });
      worker.once('error', error => { failure = error; });
      // Drain every thread before releasing the graph lock, even on failure.
      worker.once('exit', code => {
        if (failure || code || !(result instanceof Float64Array) || result.length !== 2 * chunk.length) {
          reject(failure ?? new Error('Incomplete source inventory.'));
        } else {
          data.set(result, 2 * start);
          accept();
        }
      });
    }));
  }
  await joinGraphTasks(...chunks);
  return data;
}

// Never release the writer lock or roll back a transaction while a sibling
// task is still using the checkout. Preserve input order and the first error.
export async function joinGraphTasks(...tasks) {
  const results = await Promise.allSettled(tasks.map(async task => task()));
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
  return results.map(result => result.value);
}

// Hash raw bytes in MCP's ordinal order, even for same-size, same-time edits.
// Avoid a second filesystem probe for every dirty path. Only a missing file
// or ancestor gets the deletion marker; permission and I/O errors must fail.
export function changeSetFingerprint(root, head, status, orderedPaths) {
  const hash = createHash('sha256').update(head).update(status);
  for (const path of orderedPaths) {
    hash.update(path);
    let bytes;
    try { bytes = readFileSync(resolve(root, path)); }
    catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      hash.update('<missing>');
      continue;
    }
    hash.update(createHash('sha256').update(bytes).digest());
  }
  return hash.digest('hex');
}

// Give external parsers time to start while Markdown is read. Catalogue
// staging only writes its own tables. Source rows stay unchanged until every
// task finishes, so Roslyn can still resolve names from the previous graph.
export async function prepareGraphProjections({ documentation, csharp, typescript, stageCatalogs, overlap, beforeBulkWrite }) {
  if (beforeBulkWrite) {
    // Large parser outputs need a responsive pipe reader. Keep synchronous
    // SQLite work out of this phase and avoid staging an already obsolete build.
    const results = await joinGraphTasks(documentation, csharp, typescript);
    await beforeBulkWrite();
    stageCatalogs();
    return results;
  }
  if (!overlap) {
    const [docs, roslyn] = await joinGraphTasks(documentation, csharp);
    const scripts = await typescript();
    stageCatalogs();
    return [docs, roslyn, scripts];
  }
  // Synchronous SQLite work can otherwise prevent Node from flushing a
  // large pipe. Empty batches and launch failures also release the wait.
  const cs = Promise.withResolvers();
  const ts = Promise.withResolvers();
  const parse = async (extract, sent) => {
    try { return await extract(sent.resolve); }
    finally { sent.resolve(); }
  };
  return joinGraphTasks(async () => {
    const docs = await documentation();
    await Promise.all([cs.promise, ts.promise]);
    stageCatalogs();
    return docs;
  }, () => parse(csharp, cs), () => parse(typescript, ts));
}

// Git replaces the index on each write. Only speculate about tracked names
// for an ordinary checkout, and discard them if the index changed during status.
export async function prefetchTrackedPaths(root, list, env = process.env) {
  if (env.GIT_DIR || env.GIT_INDEX_FILE || env.GIT_WORK_TREE) return;
  const version = () => {
    try {
      const index = statSync(resolve(root, '.git/index'), { bigint: true });
      if (index.isFile() && index.ino) return `${index.dev}:${index.ino}:${index.size}:${index.mtimeNs}:${index.ctimeNs}`;
    } catch {
      // Missing index, linked worktree or inaccessible metadata. Let Git decide.
    }
  };
  const before = version();
  if (!before) return;
  try {
    const paths = await list();
    return () => version() === before ? paths : undefined;
  } catch (error) {
    if (version() === before || error.name === 'AbortError') throw error;
    // Let the normal post-status read handle an intervening index replacement.
  }
}

// The caller holds the writer lock. A retry starts a new transaction and
// validates its own complete snapshot, never the prior build's output.
export async function buildStableSnapshot(build, snapshot, signal) {
  try {
    return await build();
  } catch (error) {
    if (error.code !== 'WIKI_SNAPSHOT_CHANGED' || error.rollbackError || !error.fingerprint) throw error;
    await delay(200, undefined, { signal });
    // The stability probe already reads HEAD, status and every dirty file
    // under the writer lock. It can start the new pass, but never finish it.
    const settled = await snapshot();
    if (settled.fingerprint !== error.fingerprint) throw error;
    signal.throwIfAborted();
    return await build(settled);
  }
}

export function csharpExtractionRequest(database, candidates, exists) {
  const paths = candidates.map(item => item.path);
  // Roslyn parses every context file even in syntax-only mode. In that mode
  // it visits each target in isolation, so other syntax trees are never read.
  if (paths.length > 500) return { paths, contextPaths: paths, semantic: false };
  const identifiers = [...new Set(candidates.flatMap(item => [...item.text.matchAll(/\b[A-Za-z_]\w{2,}\b/g)].map(match => match[0])))];
  const declarations = selectCSharpContextPaths(database, identifiers, candidates);
  const contextPaths = [...new Set([...paths, ...declarations])].filter(exists);
  return { paths, contextPaths, semantic: true };
}

export function selectCSharpContextPaths(database, identifiers, candidates = []) {
  const paths = new Set();
  const methodPaths = new Set();
  const limit = 300;
  // A common method like Handle can match hundreds of unrelated classes.
  // Extension methods can be called without naming the declaring class, so
  // retain even common names from the caller's own or imported namespaces.
  const maxMethodFiles = 8;
  const namespaces = new Set();
  for (const { text } of candidates) {
    for (const match of text.matchAll(/\b(?:using|namespace)\s+(?:global::)?([\w.]+)\s*[;{]/g)) {
      namespaces.add(match[1]);
    }
  }
  const namespaceJson = JSON.stringify([...namespaces]);
  for (let offset = 0; offset < identifiers.length; offset += 400) {
    const batch = identifiers.slice(offset, offset + 400);
    // Probe ix_symbols_name with its NOCASE collation, then enforce exact C# spelling.
    // Count distinct files per method name so overloads don't consume the budget.
    const rows = database.prepare(`
      WITH identifiers(name) AS (VALUES ${batch.map(() => '(?)').join(',')}),
      matches AS (
        SELECT DISTINCT s.name, f.id AS file_id, f.path, s.kind = 'method' AS method
        FROM identifiers i
        JOIN symbols s ON s.name = i.name COLLATE NOCASE AND s.name = i.name
        JOIN files f ON f.id = s.file_id
        WHERE f.language = 'csharp'
      ), counted AS (
        SELECT file_id, path, method, COUNT(*) OVER (PARTITION BY name, method) AS files FROM matches
      )
      SELECT path, MIN(method) AS methodOnly FROM counted
      WHERE NOT method OR files <= ? OR file_id IN (
        SELECT e.file_id FROM json_each(?) n CROSS JOIN typed_edges e
        WHERE e.kind = 'declared-namespace' AND e.target = n.value COLLATE NOCASE AND e.target = n.value
      )
      GROUP BY path ORDER BY methodOnly, path LIMIT ?`).iterate(...batch, maxMethodFiles, namespaceJson, limit);
    for (const row of rows) {
      if (!row.methodOnly) paths.add(row.path);
      else if (methodPaths.size < limit) methodPaths.add(row.path);
      if (paths.size === limit) return paths;
    }
  }
  // Types in a later identifier batch outrank method-only hits in earlier batches.
  for (const path of methodPaths) {
    paths.add(path);
    if (paths.size === limit) break;
  }
  return paths;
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
  skipRead = () => false, concurrency = 8, fileSystem = localFiles, statThreads = 0,
}) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Graph input concurrency must be positive.');
  if (!Number.isInteger(statThreads) || statThreads < 0 || statThreads > Math.min(8, concurrency)) {
    throw new Error('Inventory threads must fit the input concurrency limit and cannot exceed eight.');
  }
  const knownPaths = new Set(paths);
  const inventory = [...knownPaths];
  const candidates = new Array(inventory.length);
  let batch;
  if (statThreads && fileSystem === localFiles) {
    try {
      batch = await collectSourceStats(repositoryRoot, inventory, statThreads);
    } catch (error) {
      // Thread capacity is optional. Never suppress a filesystem error.
      if (error.code !== 'ERR_WORKER_INIT_FAILED') throw error;
    }
  }
  let scanned = 0, unchanged = 0, verifiedDirtyFiles = 0;
  let next = 0;
  let failed = false;
  let failure;
  const workers = Array.from({ length: Math.min(concurrency, inventory.length) }, async () => {
    while (!failed) {
      const index = next++;
      if (index >= inventory.length) return;
      const path = inventory[index];
      let absolutePath;
      try {
        let fileStat;
        if (batch) {
          if (batch[2 * index] < 0) { knownPaths.delete(path); continue; }
          fileStat = { size: batch[2 * index], mtimeMs: batch[2 * index + 1] };
        } else {
          absolutePath = resolve(repositoryRoot, path);
          try { fileStat = await fileSystem.stat(absolutePath); } catch (error) {
            if (error.code === 'ENOENT' || error.code === 'ENOTDIR') { knownPaths.delete(path); continue; }
            throw error;
          }
        }
        if (skipRead(path)) continue;
        const prior = previousFiles.get(path);
        const metadataMatches = prior && prior.size === fileStat.size && Math.abs(prior.mtime_ms - fileStat.mtimeMs) < 0.001;
        if (!force && metadataMatches && !dirtyPaths.has(path)) {
          unchanged++;
          continue;
        }
        const text = await fileSystem.readFile(absolutePath ?? resolve(repositoryRoot, path), 'utf8');
        const contentHash = createHash('sha256').update(text).digest('hex');
        if (dirtyPaths.has(path)) verifiedDirtyFiles++;
        if (!force && prior && prior.content_hash === contentHash) {
          unchanged++;
          if (!metadataMatches) {
            scanned++;
            candidates[index] = { path, stat: fileStat, prior, text: null, contentHash, metadataOnly: true };
          }
          continue;
        }
        scanned++;
        candidates[index] = { path, stat: fileStat, prior, text, contentHash, metadataOnly: false };
      } catch (error) {
        if (!failed) { failed = true; failure = error; }
      }
    }
  });
  // Drain already dispatched reads before returning or rejecting. The writer
  // retains its lock until every worker settles, including on input failures.
  await Promise.all(workers);
  if (failed) throw failure;
  return { knownPaths, candidates: candidates.filter(Boolean), scanned, unchanged, verifiedDirtyFiles };
}
