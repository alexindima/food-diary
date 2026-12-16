import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { findLexicalCandidates, findWeightedIdentityCandidates } from './code-graph-candidates.mjs';
import { findIdentityCandidates } from './code-graph-identity.mjs';
import { inspectProjectionOwnership } from './code-graph-maintenance.mjs';
import { createContextSourceReader, prefetchContextCatalog, replaceContextSearchRecords, repairMissingContextMirrors, contextRowRange, hasDenseContextProjection } from './code-graph-context-projection.mjs';

test('catalog prefetch survives only an unchanged snapshot on the writer connection', () => {
  const directory = mkdtempSync(join(tmpdir(), 'wiki-catalog-snapshot-'));
  const path = join(directory, 'graph.sqlite');
  const db = new DatabaseSync(path);
  const other = new DatabaseSync(path);
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE query_documents(body); INSERT INTO query_documents VALUES ('initial')");
    const reads = [];
    const read = (connection, full) => {
      reads.push(full);
      return connection.prepare('SELECT body FROM query_documents').get().body;
    };
    const stable = prefetchContextCatalog(db, read);
    db.exec('BEGIN IMMEDIATE');
    assert.equal(stable(false), 'initial');
    db.exec('COMMIT');
    assert.deepEqual(reads, [false]);

    const concurrent = prefetchContextCatalog(db, read);
    other.exec("UPDATE query_documents SET body='another writer'");
    db.exec('BEGIN IMMEDIATE');
    assert.equal(concurrent(false), 'another writer');
    db.exec('COMMIT');
    const local = prefetchContextCatalog(db, read);
    db.exec("BEGIN IMMEDIATE; UPDATE query_documents SET body='this writer'");
    assert.equal(local(true), 'this writer');
    db.exec('ROLLBACK');
    assert.equal(prefetchContextCatalog(db, read)(false), 'another writer');
    assert.deepEqual(reads, [false, false, true, false, true, false]);
  } finally {
    other.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('indexed source reads preserve duplicate symbols, binary ordering, empty files and live file changes', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE symbols(file_id INTEGER,name TEXT);
      CREATE INDEX ix_symbols_file ON symbols(file_id);
      CREATE TABLE file_tokens(file_id INTEGER,token TEXT,PRIMARY KEY(file_id,token)) WITHOUT ROWID;
      INSERT INTO symbols VALUES (1,'z'),(1,'Alpha'),(2,'unrelated'),(1,'Alpha'),(1,'alpha'),(1,'ёж');
      INSERT INTO file_tokens VALUES (1,'z'),(2,'unrelated'),(1,'Alpha'),(1,'alpha'),(1,'ёж');`);
    const reader = createContextSourceReader(db);
    assert.deepEqual(reader.symbols(1), ['Alpha', 'Alpha', 'alpha', 'z', 'ёж']);
    assert.deepEqual(reader.tokens(1), ['Alpha', 'alpha', 'z', 'ёж']);
    assert.deepEqual(reader.symbols(3), []);
    assert.deepEqual(reader.tokens(3), []);
    // A reader must not reuse a prior empty result after the writer changes a file.
    db.prepare('INSERT INTO file_tokens VALUES (?,?)').run(3, 'новый');
    assert.deepEqual(reader.tokens(3), ['новый']);
    db.prepare('DELETE FROM symbols WHERE file_id=?').run(1);
    assert.deepEqual(reader.symbols(1), []);
    const statements = [];
    const observed = createContextSourceReader({ prepare(sql) { statements.push(sql); return db.prepare(sql); } });
    assert.deepEqual(observed.tokens(2), ['unrelated']);
    for (const sql of statements) {
      const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(1).map(row => row.detail).join('\n');
      assert.match(plan, /SEARCH .* (?:INDEX|PRIMARY KEY).*file_id=\?/);
      assert.doesNotMatch(plan, /SCAN (?:symbols|file_tokens)/);
    }
  } finally { db.close(); }
});

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fixture = (path = ':memory:') => {
  const database = new DatabaseSync(path);
  database.exec(`CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT);
    CREATE VIRTUAL TABLE context_search USING fts5(record_type UNINDEXED,record_key UNINDEXED,
      path,source_path UNINDEXED,category UNINDEXED,title,body);
    CREATE VIRTUAL TABLE context_search_identity USING fts5(path,title);
    CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY,record_type,path,layer,module,role,is_test,extension);`);
  return database;
};
const descriptor = (key, body = 'star orchard', path = 'Area/Shared.cs') => {
  const value = ['code', key, path, path, 'fixture', 'звёздный orchard', body];
  return { fingerprint: hash(value), source: { path }, value };
};
const refresh = (database, records, environmentFingerprint = 'environment', failAt = -1) => {
  database.exec('BEGIN IMMEDIATE');
  try {
    const fingerprint = hash([environmentFingerprint, records.map(record => record.fingerprint)]);
    const result = replaceContextSearchRecords(database, records, { fingerprint, environmentFingerprint }, (record, rowId) => {
      database.prepare('INSERT INTO context_search(rowid,record_type,record_key,path,source_path,category,title,body) VALUES (?,?,?,?,?,?,?,?)')
        .run(rowId, ...record.value);
      if (rowId === failAt) throw new Error('injected interrupted projection');
      database.prepare('INSERT INTO context_search_identity(rowid,path,title) VALUES (?,?,?)').run(rowId, record.value[2], record.value[5]);
      database.prepare('INSERT INTO context_search_features VALUES (?,?,?,?,?,?,?,?)')
        .run(rowId, record.value[0], record.value[2], 'application', 'Area', 'handler', 0, '.cs');
    });
    database.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)').run('context_search_fingerprint', fingerprint);
    database.exec('COMMIT');
    return result;
  } catch (error) { database.exec('ROLLBACK'); throw error; }
};
const snapshot = database => ({
  records: database.prepare('SELECT rowid,* FROM context_search ORDER BY rowid').all(),
  identity: database.prepare('SELECT rowid,* FROM context_search_identity ORDER BY rowid').all(),
  features: database.prepare('SELECT * FROM context_search_features ORDER BY context_rowid').all(),
  matches: database.prepare(`SELECT rowid,record_key,bm25(context_search) score FROM context_search
    WHERE context_search MATCH '"orchard"* OR "star"*' ORDER BY score,path,rowid`).all(),
});

const repairState = records => ({ fingerprint: hash(['environment', records.map(record => record.fingerprint)]), environmentFingerprint: 'environment' });
const fixtureFeatures = () => ({layer:'application',module:'Area',role:'handler',isTest:0,extension:'.cs'});

test('changing one document keeps unchanged layout pages out of the SQLite write-ahead log', () => {
  const directory = mkdtempSync(join(tmpdir(), 'wiki-projection-wal-'));
  const db = fixture(join(directory, 'graph.sqlite'));
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
    const records = Array.from({ length: 8192 }, (_, i) => descriptor(String(i), 'star', `Area/${i}.cs`));
    refresh(db, records);
    const bytes = db.prepare("SELECT length(value) bytes FROM metadata WHERE key='context_search_record_cache'").get().bytes;
    const pageSize = db.prepare('PRAGMA page_size').get().page_size;
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    records[4000] = descriptor('4000', 'orchard', 'Area/4000.cs');
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 1, deletedRecords: 1 });
    const { log } = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
    assert.ok(log > 0 && log * pageSize < bytes,
      `a single edit rewrote the layout in WAL (${log} pages of ${pageSize} bytes, ${bytes} layout bytes)`);
    assert.equal(db.prepare("SELECT count(*) n FROM context_search WHERE context_search MATCH 'body:orchard'").get().n, 1);
    assert.equal(refresh(db, records).writtenRecords, 0);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('healthy dense projections need no second join, even after a one-file edit', () => {
  const db = fixture();
  const initial = [descriptor('a'), descriptor('b'), descriptor('c')];
  const queries = [];
  const observed = {
    exec: sql => db.exec(sql),
    prepare(sql) { queries.push(sql); return db.prepare(sql); },
  };
  try {
    refresh(db, initial);
    const edited = [initial[0], descriptor('b', 'updated orchard'), initial[2]];
    assert.deepEqual(refresh(observed, edited), { mode: 'incremental', writtenRecords: 1, deletedRecords: 1 });
    assert.deepEqual(inspectProjectionOwnership(observed, []), inspectProjectionOwnership(db, []));
    assert.equal(queries.filter(sql => /JOIN\s+context_search(?:_features)?\b/i.test(sql)).length, 1,
      'the ownership scan should be the only join between FTS and its feature mirror');
  } finally { db.close(); }
});

test('both FTS ranges detect gaps and truncated tails with or without a docsize shadow', () => {
  for (const columnsize of [0, 1]) {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY); INSERT INTO context_search_features VALUES (1),(2),(3)');
      for (const table of ['context_search', 'context_search_identity']) {
        db.exec(`CREATE VIRTUAL TABLE ${table} USING fts5(body, columnsize=${columnsize});
          INSERT INTO ${table}(rowid,body) VALUES (1,'one'),(2,''),(3,'три')`);
      }
      const queries = [];
      const observed = { prepare(sql) { queries.push(sql); return db.prepare(sql); } };
      const dense = () => hasDenseContextProjection(observed, contextRowRange(observed), 3);
      assert.equal(dense(), true);
      assert.equal(queries.filter(sql => /FROM context_search(?:_identity)?_docsize\b/.test(sql)).length, 2 * columnsize);
      for (const table of ['context_search', 'context_search_identity']) {
        db.exec(`UPDATE ${table} SET rowid=4 WHERE rowid=2`);
        assert.equal(dense(), false);
        db.exec(`UPDATE ${table} SET rowid=2 WHERE rowid=4`);
      }
      db.exec(`DELETE FROM context_search WHERE rowid=3; DELETE FROM context_search_identity WHERE rowid=3;
        DELETE FROM context_search_features WHERE context_rowid=3`);
      assert.equal(dense(), false);
    } finally { db.close(); }
  }
});

test('feature endpoints prove density only for a true integer rowid alias', () => {
  for (const key of ['INTEGER PRIMARY KEY DESC', 'INT PRIMARY KEY', 'INTEGER UNIQUE', 'INTEGER PRIMARY KEY']) {
    const db = fixture();
    try {
      refresh(db, [descriptor('a'), descriptor('b'), descriptor('c')]);
      db.exec(`DROP TABLE context_search_features; CREATE TABLE context_search_features(context_rowid ${key});
        INSERT INTO context_search_features VALUES (1),(2),(3)`);
      const dense = () => hasDenseContextProjection(db, contextRowRange(db), 3);
      assert.equal(dense(), true);
      // A separate key index can contain NULL without changing count, min or max.
      db.prepare('UPDATE context_search_features SET context_rowid=? WHERE context_rowid=2')
        .run(key === 'INTEGER PRIMARY KEY' ? 4 : null);
      assert.equal(dense(), false, key);
    } finally { db.close(); }
  }
});

test('equal row counts cannot conceal gaps, duplicate feature ids, orphans or invalid legacy ids', () => {
  const initial = [descriptor('a'), descriptor('b'), descriptor('c')];
  for (const badId of [null, 0, 1, 1.5, 4]) {
    const db = fixture();
    try {
      refresh(db, initial);
      const expected = snapshot(db);
      db.exec('CREATE TABLE legacy AS SELECT * FROM context_search_features; DROP TABLE context_search_features; ALTER TABLE legacy RENAME TO context_search_features');
      db.prepare('UPDATE context_search_features SET context_rowid=? WHERE context_rowid=2').run(badId);
      const report = inspectProjectionOwnership(db, []);
      assert.ok(report.findings.some(row => row.kind === 'missing-projection-features' && row.recordId === 2));
      assert.ok(report.findings.some(row => row.kind === (badId === 1 ? 'duplicate-projection-features' : 'orphan-projection-features')));
      assert.equal(refresh(db, initial).mode, 'full');
      assert.deepEqual(snapshot(db), expected);
    } finally { db.close(); }
  }
});

test('missing mirrors of verified unchanged records repair without rewriting any healthy FTS body', () => {
  const db = fixture();
  const records = [descriptor('a'), descriptor('b'), descriptor('c')];
  try {
    refresh(db, records);
    const expected = snapshot(db);
    db.prepare('DELETE FROM context_search_features WHERE context_rowid=2').run();
    db.prepare('DELETE FROM context_search_identity WHERE rowid=3').run();
    const changes = db.prepare('SELECT total_changes() changes').get().changes;
    db.exec('BEGIN IMMEDIATE');
    const repair = repairMissingContextMirrors(db,records,repairState(records),fixtureFeatures);
    db.exec('COMMIT');
    assert.deepEqual(repair,{mode:'mirror-repair',repairedFeatures:1,repairedIdentity:1});
    assert.deepEqual(snapshot(db),expected);
    // FTS identity updates have their own internal writes. The body FTS rows
    // and their dense ordinals must still equal the complete original snapshot.
    assert.ok(db.prepare('SELECT total_changes() changes').get().changes > changes);
  } finally { db.close(); }
});

test('mirror repair rejects changed sources, invalid receipts, orphan features/identity and missing body records', () => {
  const records = [descriptor('a'),descriptor('b'),descriptor('c')];
  const corruptions = [
    db => db.prepare("DELETE FROM metadata WHERE key='context_search_record_cache'").run(),
    db => db.prepare("UPDATE metadata SET value='invalid' WHERE key='context_search_record_cache'").run(),
    db => db.prepare("UPDATE metadata SET value=json_set(value,'$.environmentFingerprint','changed') WHERE key='context_search_record_cache'").run(),
    db => db.prepare("UPDATE metadata SET value=json_set(value,'$.records[0]',json_extract(value,'$.records[1]')) WHERE key='context_search_record_cache'").run(),
    db => db.prepare("UPDATE metadata SET value=json_set(value,'$.records[0]','invalid') WHERE key='context_search_record_cache'").run(),
    db => db.prepare('INSERT INTO context_search_features VALUES (99,?,?,?,?,?,?,?)').run('code','orphan','other','other','other',0,'.cs'),
    db => db.prepare('INSERT INTO context_search_identity(rowid,path,title) VALUES (99,?,?)').run('orphan','orphan'),
    db => db.prepare('DELETE FROM context_search WHERE rowid=2').run(),
  ];
  for (const corrupt of corruptions) {
    const db = fixture();
    try {
      refresh(db,records);
      corrupt(db);
      const before = snapshot(db);
      assert.equal(repairMissingContextMirrors(db,records,repairState(records),fixtureFeatures),null);
      assert.deepEqual(snapshot(db),before);
      assert.equal(refresh(db,records).mode,'full');
    } finally { db.close(); }
  }
  const db = fixture();
  try {
    refresh(db,records);
    const changed = [descriptor('a','changed source'),records[1],records[2]];
    assert.equal(repairMissingContextMirrors(db,changed,repairState(changed),fixtureFeatures),null);
  } finally { db.close(); }
});

test('failed mirror repair rolls back complete feature rows before retrying', () => {
  const db = fixture();
  const records = [descriptor('a'),descriptor('b'),descriptor('c')];
  try {
    refresh(db,records);
    const complete = snapshot(db);
    db.prepare('DELETE FROM context_search_features WHERE context_rowid IN (1,2)').run();
    const missing = snapshot(db);
    db.exec('BEGIN IMMEDIATE');
    let calls = 0;
    assert.throws(() => repairMissingContextMirrors(db,records,repairState(records),() => {
      if (++calls === 2) throw new Error('interrupted mirror repair');
      return fixtureFeatures();
    }),/interrupted mirror repair/);
    db.exec('ROLLBACK');
    assert.deepEqual(snapshot(db),missing);
    db.exec('BEGIN IMMEDIATE');
    repairMissingContextMirrors(db,records,repairState(records),fixtureFeatures);
    db.exec('COMMIT');
    assert.deepEqual(snapshot(db),complete);
  } finally { db.close(); }
});

test('incremental projection matches full replacement including dense ordinals, ties and FTS scores', () => {
  const db = fixture();
  const reference = fixture();
  try {
    let records = [descriptor('a'), descriptor('b'), descriptor('c', 'star orchard ' + 'detail '.repeat(10000))];
    const compare = () => {
      reference.prepare("DELETE FROM metadata WHERE key='context_search_record_cache'").run();
      refresh(reference, records);
      assert.deepEqual(snapshot(db), snapshot(reference));
    };
    assert.equal(refresh(db, records).mode, 'full');
    compare();
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 0, deletedRecords: 0 });
    records = [records[0], descriptor('b', 'orchard updated'), records[2]];
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 1, deletedRecords: 1 });
    compare();
    records = [descriptor('inserted'), ...records];
    assert.equal(refresh(db, records).writtenRecords, 4);
    compare();
    records.splice(1, 1);
    assert.equal(refresh(db, records).writtenRecords, 2);
    compare();
    records = records.toReversed();
    refresh(db, records);
    compare();
    records = [];
    assert.equal(refresh(db, records).deletedRecords, 3);
    compare();
  } finally { db.close(); reference.close(); }
});

// Physical ids may differ across paths. Compare the complete logical contents,
// the order inside each path, and the readers' bounded candidate sets.
const logicalSnapshot = db => ({
  rows: db.prepare('SELECT * FROM context_search ORDER BY path,rowid').all(),
  identity: db.prepare('SELECT * FROM context_search_identity ORDER BY path,rowid').all(),
  features: db.prepare('SELECT record_type,path,layer,module,role,is_test,extension FROM context_search_features ORDER BY path,context_rowid').all(),
  matches: db.prepare("SELECT record_key,bm25(context_search) score FROM context_search WHERE context_search MATCH 'orchard' ORDER BY score,path,rowid").all(),
  lexical: findLexicalCandidates(db, 'orchard', 5),
  weighted: findWeightedIdentityCandidates(db, 'orchard', 5),
  identityMatches: findIdentityCandidates(db, 'orchard', 5),
  distinct: findIdentityCandidates(db, 'orchard', 5, true).map(({ rowId, ...candidate }) => candidate),
});

test('insert, edit and delete retain unrelated dense slots and the full reader order across paths', () => {
  const db = fixture();
  const reference = fixture();
  const file = key => descriptor(key, 'star orchard', 'Area/' + key + '.cs');
  const shared = descriptor('companion', 'star orchard', 'Area/001.cs');
  shared.source = { path: '', sourcePath: shared.source.path };
  const records = Array.from({ length: 100 }, (_, i) => file(String(i).padStart(3, '0')));
  records.push(shared);
  const compare = () => {
    reference.prepare("DELETE FROM metadata WHERE key='context_search_record_cache'").run();
    refresh(reference, records);
    assert.deepEqual(logicalSnapshot(db), logicalSnapshot(reference));
    assert.deepEqual(inspectProjectionOwnership(db, []), inspectProjectionOwnership(reference, []));
  };
  try {
    refresh(db, records);
    records.unshift(file('000-first'));
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 1, deletedRecords: 0 });
    compare();
    records[0] = descriptor('000-first', 'edited orchard', records[0].source.path);
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 1, deletedRecords: 1 });
    records.splice(1, 1);
    const before = snapshot(db);
    assert.throws(() => refresh(db, records, 'environment', 1), /interrupted projection/);
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 1, deletedRecords: 2 });
    compare();
    const complete = snapshot(db);
    db.exec('DELETE FROM context_search_features WHERE context_rowid=1; DELETE FROM context_search_identity WHERE rowid=2');
    assert.equal(repairMissingContextMirrors(db, records, repairState(records), fixtureFeatures).mode, 'mirror-repair');
    assert.deepEqual(snapshot(db), complete);
    records.reverse();
    assert.equal(refresh(db, records).writtenRecords, 2);
    compare();
    assert.equal(refresh(db, records).writtenRecords, 0);
  } finally { db.close(); reference.close(); }
});

test('repeated fingerprints keep all their slots during a no-op and mirror recovery', () => {
  const db = fixture();
  try {
    const first = descriptor('a', 'star', 'A.cs');
    const second = descriptor('b', 'orchard', 'B.cs');
    const records = [first, second, second, first];
    refresh(db, records);
    const before = snapshot(db);
    assert.deepEqual(refresh(db, records), { mode: 'incremental', writtenRecords: 0, deletedRecords: 0 });
    db.exec('DELETE FROM context_search_features WHERE context_rowid = 2');
    assert.equal(repairMissingContextMirrors(db, records, repairState(records), fixtureFeatures).mode, 'mirror-repair');
    assert.deepEqual(snapshot(db), before);
  } finally { db.close(); }
});

test('legacy, stale or invalid cache and incomplete projections force complete recovery', () => {
  const db = fixture();
  const reference = fixture();
  const records = [descriptor('a'), descriptor('b'), descriptor('c')];
  try {
    refresh(reference, records);
    const corruptions = [
      () => db.prepare("DELETE FROM metadata WHERE key='context_search_record_cache'").run(),
      () => db.prepare("UPDATE metadata SET value='invalid JSON' WHERE key='context_search_record_cache'").run(),
      () => db.prepare("UPDATE metadata SET value='stale' WHERE key='context_search_fingerprint'").run(),
      () => db.prepare("UPDATE metadata SET value=json_set(value,'$.schemaVersion',1) WHERE key='context_search_record_cache'").run(),
      () => db.prepare("UPDATE metadata SET value=json_set(value,'$.records[0]',json_extract(value,'$.records[1]')) WHERE key='context_search_record_cache'").run(),
      () => db.prepare("UPDATE metadata SET value=json_set(value,'$.records[0]','invalid') WHERE key='context_search_record_cache'").run(),
      () => db.prepare('DELETE FROM context_search_features WHERE context_rowid=2').run(),
      () => db.prepare('INSERT INTO context_search_features VALUES (99,?,?,?,?,?,?,?)').run('code','orphan','other','other','other',0,'.cs'),
      () => db.prepare('DELETE FROM context_search_identity WHERE rowid=2').run(),
      () => db.prepare('UPDATE context_search SET rowid=4 WHERE rowid=2').run(),
    ];
    for (const corrupt of corruptions) {
      refresh(db, records);
      corrupt();
      assert.deepEqual(refresh(db, records), { mode: 'full', writtenRecords: 3, deletedRecords: 3 });
      assert.deepEqual(snapshot(db), snapshot(reference));
    }
    assert.equal(refresh(db, records, 'changed ownership or schema').mode, 'full');
    assert.deepEqual(snapshot(db), snapshot(reference));
  } finally { db.close(); reference.close(); }
});

test('interrupted incremental writes roll back all mirrors and cache state before a successful retry', () => {
  const db = fixture();
  try {
    const records = [descriptor('a'), descriptor('b'), descriptor('c')];
    refresh(db, records);
    const before = snapshot(db);
    const metadata = db.prepare('SELECT * FROM metadata ORDER BY key').all();
    const changed = [descriptor('a', 'orchard changed'), records[1], descriptor('c', 'star changed')];
    assert.throws(() => refresh(db, changed, 'environment', 3), /injected interrupted projection/);
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(db.prepare('SELECT * FROM metadata ORDER BY key').all(), metadata);
    assert.deepEqual(refresh(db, changed), { mode: 'incremental', writtenRecords: 2, deletedRecords: 2 });
  } finally { db.close(); }
});
