import { createHash } from 'node:crypto';
import { inspectProjectionCompleteness } from './code-graph-maintenance.mjs';

// A prefetch belongs to a single writer attempt and connection. Verify its
// version inside BEGIN IMMEDIATE. SQLite's data_version detects commits from
// other connections, while refreshQueryLayer reports our own catalog changes.
export function prefetchContextCatalog(database, read) {
  const version = database.prepare('PRAGMA data_version');
  const before = version.get().data_version;
  const catalog = read(database, false);
  return changed => !changed && Number.isInteger(before) && version.get().data_version === before
    ? catalog : read(database, true);
}

// Both lookups use existing file_id indexes. Read source features only when a
// code record is rendered, including on full rebuilds, without hydrating maps
// of every token and symbol in the repository.
export function createContextSourceReader(database) {
  const symbols = database.prepare('SELECT name FROM symbols WHERE file_id = ? ORDER BY name');
  const tokens = database.prepare('SELECT token FROM file_tokens WHERE file_id = ? ORDER BY token');
  return {
    symbols: fileId => symbols.all(fileId).map(row => row.name),
    tokens: fileId => tokens.all(fileId).map(row => row.token),
  };
}

// FTS5 maintains one compact docsize row per document, including empty bodies.
// Legacy columnsize=0 projections have no such shadow. Check the table type
// before trusting it, just like contextDocumentCount in the batch reader.
export function contextRowRange(database, identity = false) {
  const table = identity ? 'context_search_identity' : 'context_search';
  const sizes = database.prepare("SELECT 1 FROM pragma_table_list(?) WHERE type = 'shadow'").get(`${table}_docsize`);
  return sizes ? integerKeyRange(database, table + '_docsize', 'id')
    : database.prepare(`SELECT COUNT(*) count, MIN(rowid) first, MAX(rowid) last FROM ${table}`).get();
}

// Separate scalar subqueries let SQLite use its fast count and two B-tree
// endpoints. Combining all three aggregates would scan every row.
function integerKeyRange(database, table, column) {
  return database.prepare(`SELECT (SELECT COUNT(*) FROM ${table}) count,
    (SELECT MIN(${column}) FROM ${table}) first, (SELECT MAX(${column}) FROM ${table}) last`).get();
}

// FTS rowids are unique integers. Dense, equally sized FTS ranges therefore
// name exactly the same documents. Prove the same for the feature mirror,
// even if a legacy table has no primary key, without rescanning either FTS.
export function hasDenseContextProjection(database, search, expectedCount) {
  if (!search.count || search.count !== expectedCount || search.first !== 1 || search.last !== search.count) return false;
  const identity = contextRowRange(database, true);
  if (identity.count !== search.count || identity.first !== 1 || identity.last !== search.count) return false;
  // An INTEGER PRIMARY KEY alias is unique, integral and non-null. Exclude
  // composite keys, WITHOUT ROWID and PRIMARY KEY DESC (separate PK index).
  const rowid = database.prepare(`SELECT 1 FROM pragma_table_info('context_search_features')
    WHERE name='context_rowid' AND type='INTEGER' AND pk=1
      AND NOT EXISTS (SELECT 1 FROM pragma_index_list('context_search_features') WHERE origin='pk')`).get();
  if (rowid) {
    const features = integerKeyRange(database, 'context_search_features', 'context_rowid');
    return features.count === search.count && features.first === 1 && features.last === search.count;
  }
  // Isolate DISTINCT so SQLite can exploit the integer primary key without
  // sorting a temporary tree. Legacy mirrors still have to prove uniqueness.
  const features = database.prepare(`SELECT
    (SELECT COUNT(*) FROM context_search_features) count,
    (SELECT COUNT(DISTINCT context_rowid) FROM context_search_features) ids,
    EXISTS(SELECT 1 FROM context_search_features
      WHERE typeof(context_rowid) <> 'integer' OR context_rowid NOT BETWEEN 1 AND ?) invalid`).get(search.count);
  return features.count === search.count && features.ids === search.count && features.invalid === 0;
}

// The projection fingerprint describes the canonical input. The cache is in
// physical row order, so validate that layout separately before reusing it.
function layoutHash(fingerprint, environmentFingerprint, records) {
  return createHash('sha256').update(JSON.stringify([fingerprint, environmentFingerprint, records])).digest('hex');
}

function readLayout(database, fingerprint, environmentFingerprint, records) {
  if (typeof fingerprint !== 'string') return null;
  let cache;
  try { cache = JSON.parse(database.prepare("SELECT value FROM metadata WHERE key='context_search_record_cache'").get()?.value); }
  catch { return null; }
  if (cache?.schemaVersion !== 2 || cache.fingerprint !== fingerprint || cache.environmentFingerprint !== environmentFingerprint
      || !Array.isArray(cache.records)
      // Matching freshly computed SHA-256 values are already known to be hex.
      // Moved and stale slots still require validation, as does the full checksum.
      || !cache.records.every((value, i) => typeof value === 'string' &&
        (value === records[i]?.fingerprint || /^[a-f0-9]{64}$/.test(value)))
      || cache.layoutHash !== layoutHash(fingerprint, environmentFingerprint, cache.records)) return null;
  return cache.records;
}

// Both readers break ties by path before rowid. Reserve surviving rows in the
// new dense range, fill holes with unmatched records (including a displaced
// tail), then assign each path's slots in canonical input order. This preserves
// ties between code, query documents and guides sharing a path.
function placeRecords(records, previous) {
  // At most one unmatched slot in canonical order needs no remapping.
  // A shifted layout or a second edit still uses the full tie-preserving pass.
  if (records.length === previous.length) {
    let differences = 0;
    for (let i = 0; i < records.length; i++) {
      if (records[i].fingerprint !== previous[i] && ++differences > 1) break;
    }
    if (differences <= 1) return records;
  }
  const available = new Map();
  for (let index = 0; index < Math.min(previous.length, records.length); index++) {
    const fingerprint = previous[index];
    if (!available.has(fingerprint)) available.set(fingerprint, []);
    available.get(fingerprint).push(index);
  }
  const paths = new Map();
  const slots = new Array(records.length);
  const pending = [];
  for (const record of records) {
    const path = record.source.path || record.source.sourcePath;
    let group = paths.get(path);
    if (!group) {
      group = { records: [], next: 0 };
      paths.set(path, group);
    }
    group.records.push(record);
    const index = available.get(record.fingerprint)?.pop();
    if (index === undefined) pending.push(group);
    else slots[index] = group;
  }
  let next = 0;
  return Array.from(slots, slot => {
    const group = slot ?? pending[next++];
    return group.records[group.next++];
  });
}

// Repair only missing mirrors of an unchanged, densely ordered projection.
// The caller owns the transaction and provides the same complete feature
// derivation as a full refresh. Any uncertain cache or structural damage falls
// back to the ordinary rebuild; healthy FTS bodies are never rewritten here.
export function repairMissingContextMirrors(database, records, { fingerprint, environmentFingerprint }, featuresFor) {
  const metadata = database.prepare("SELECT value FROM metadata WHERE key='context_search_fingerprint'").get()?.value;
  if (metadata !== fingerprint) return null;
  const previous = readLayout(database, fingerprint, environmentFingerprint, records);
  if (previous?.length !== records.length
      || placeRecords(records, previous).some((record, index) => record.fingerprint !== previous[index])) return null;
  const current = contextRowRange(database);
  if (current.count !== records.length || current.count === 0 || current.first !== 1 || current.last !== current.count) return null;
  if (inspectProjectionCompleteness(database).some(finding => finding.kind !== 'missing-projection-features')) return null;
  if (database.prepare(`SELECT 1 FROM context_search_identity identity LEFT JOIN context_search search ON search.rowid=identity.rowid
      WHERE search.rowid IS NULL LIMIT 1`).get()) return null;
  const missingFeatures = database.prepare(`SELECT search.rowid id, search.record_type recordType, search.path
    FROM context_search search LEFT JOIN context_search_features features ON features.context_rowid=search.rowid
    WHERE features.context_rowid IS NULL ORDER BY search.rowid`).all();
  const missingIdentity = database.prepare(`SELECT search.rowid id, search.path, search.title
    FROM context_search search LEFT JOIN context_search_identity identity ON identity.rowid=search.rowid
    WHERE identity.rowid IS NULL ORDER BY search.rowid`).all();
  const insertFeatures = database.prepare(`INSERT INTO context_search_features(context_rowid,record_type,path,layer,module,role,is_test,extension)
    VALUES (?,?,?,?,?,?,?,?)`);
  const insertIdentity = database.prepare('INSERT INTO context_search_identity(rowid,path,title) VALUES (?,?,?)');
  for (const row of missingFeatures) {
    const features = featuresFor(row.path, row.recordType);
    insertFeatures.run(row.id,row.recordType,row.path,features.layer,features.module,features.role,features.isTest,features.extension);
  }
  for (const row of missingIdentity) insertIdentity.run(row.id,row.path,row.title);
  return { mode: 'mirror-repair', repairedFeatures: missingFeatures.length, repairedIdentity: missingIdentity.length };
}

// The graph writer owns the transaction. Cache state is published with the
// projection, so a failed write cannot make a later refresh skip missing rows.
export function replaceContextSearchRecords(database, records, { fingerprint, environmentFingerprint }, writeRecord) {
  const metadata = database.prepare("SELECT value FROM metadata WHERE key='context_search_fingerprint'").get()?.value;
  const previous = readLayout(database, metadata, environmentFingerprint, records);
  const current = contextRowRange(database);
  const incremental = hasDenseContextProjection(database, current, previous?.length);
  const layout = incremental ? placeRecords(records, previous) : records;
  let writtenRecords = 0;
  let deletedRecords = 0;
  if (!incremental) {
    database.exec('DELETE FROM context_search_features; DELETE FROM context_search_identity; DELETE FROM context_search');
    deletedRecords = current.count;
  }
  const deleteFeatures = database.prepare('DELETE FROM context_search_features WHERE context_rowid = ?');
  const deleteIdentity = database.prepare('DELETE FROM context_search_identity WHERE rowid = ?');
  const deleteRecord = database.prepare('DELETE FROM context_search WHERE rowid = ?');
  for (const [index, record] of layout.entries()) {
    if (incremental && previous[index] === record.fingerprint) continue;
    const rowId = index + 1;
    if (incremental && rowId <= current.count) {
      deleteFeatures.run(rowId);
      deleteIdentity.run(rowId);
      deleteRecord.run(rowId);
      deletedRecords++;
    }
    writeRecord(record, rowId);
    writtenRecords++;
  }
  if (incremental && current.count > records.length) {
    database.prepare('DELETE FROM context_search_features WHERE context_rowid > ?').run(records.length);
    database.prepare('DELETE FROM context_search_identity WHERE rowid > ?').run(records.length);
    database.prepare('DELETE FROM context_search WHERE rowid > ?').run(records.length);
    deletedRecords += current.count - records.length;
  }
  const fingerprints = layout.map(record => record.fingerprint);
  // The layout spans hundreds of pages. An in-place update lets SQLite skip
  // unchanged overflow pages for same-size edits. REPLACE deletes them first.
  database.prepare('INSERT INTO metadata(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .run('context_search_record_cache', JSON.stringify({ schemaVersion: 2, fingerprint, environmentFingerprint,
      records: fingerprints, layoutHash: layoutHash(fingerprint, environmentFingerprint, fingerprints) }));
  return { mode: incremental ? 'incremental' : 'full', writtenRecords, deletedRecords };
}
