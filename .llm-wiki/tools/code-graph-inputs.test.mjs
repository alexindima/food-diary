import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { collectGraphInputs, frontendResourceKind, frontendResourceTerms, selectCSharpContextPaths } from './code-graph-inputs.mjs';
import * as inputs from './code-graph-inputs.mjs';

test('large syntax-only Roslyn batches parse just the changed targets and semantic batches keep their declarations', () => {
  const targets = Array.from({ length: 501 }, (_, i) => ({ path: `Targets/${i}.cs`, text: 'class Caller : IContract {}' }));
  const paths = targets.map(item => item.path);
  const syntax = inputs.csharpExtractionRequest(null, targets, () => assert.fail('unexpected context probe'));
  assert.deepEqual(syntax, { paths, contextPaths: paths, semantic: false });
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT, language TEXT);
      CREATE TABLE symbols(file_id INTEGER, name TEXT, kind TEXT);
      CREATE TABLE typed_edges(file_id INTEGER, kind TEXT, target TEXT);
      INSERT INTO files VALUES (1,'IContract.cs','csharp'), (2,'Removed.cs','csharp');
      INSERT INTO symbols VALUES (1,'IContract','interface'), (2,'IContract','interface');`);
    const request = inputs.csharpExtractionRequest(db, targets.slice(0, 500), path => path !== 'Removed.cs');
    assert.deepEqual(request, { paths: paths.slice(0, 500), contextPaths: [...paths.slice(0, 500), 'IContract.cs'], semantic: true });
  } finally { db.close(); }
});

test('Roslyn context reserves its 300 paths for distinct C# declarations with exact names across batches', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT UNIQUE, language TEXT);
      CREATE TABLE symbols(file_id INTEGER, name TEXT, kind TEXT DEFAULT 'class');
      CREATE TABLE typed_edges(file_id INTEGER, kind TEXT, target TEXT);
      CREATE INDEX ix_symbols_name ON symbols(name COLLATE NOCASE);
      INSERT INTO files VALUES (1, 'A.ts', 'typescript'), (2, 'B.mjs', 'javascript'), (3, 'C.cs', 'csharp');
      INSERT INTO symbols(file_id, name) VALUES (1, 'Handle'), (2, 'Handle'), (3, 'handle');`);
    assert.deepEqual([...selectCSharpContextPaths(db, ['Handle'])], []);
    assert.deepEqual([...selectCSharpContextPaths(db, ['handle'])], ['C.cs']);

    const file = db.prepare("INSERT INTO files VALUES (?, ?, 'csharp')");
    const symbol = db.prepare('INSERT INTO symbols(file_id, name) VALUES (?, ?)');
    const paths = Array.from({ length: 301 }, (_, i) => `Target${1000 + i}.cs`);
    for (let i = paths.length - 1; i >= 0; i--) {
      file.run(10 + i, paths[i]);
      symbol.run(10 + i, i < 299 ? 'Handle' : 'Save');
    }
    // Overloads and a second match in an earlier file must leave space for the last path.
    symbol.run(10, 'Handle');
    symbol.run(10, 'Save');
    const identifiers = ['Handle', ...Array.from({ length: 399 }, (_, i) => `Other${i}`), 'Save'];
    assert.deepEqual([...selectCSharpContextPaths(db, identifiers)], paths.slice(0, 300));
  } finally { db.close(); }
});

test('common method names cannot crowd out types, overloads or a rare extension method', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE files(id INTEGER PRIMARY KEY, path TEXT UNIQUE, language TEXT);
      CREATE TABLE symbols(file_id INTEGER, name TEXT, kind TEXT);
      CREATE TABLE typed_edges(file_id INTEGER, kind TEXT, target TEXT);
      CREATE INDEX ix_edges_kind_target ON typed_edges(kind, target COLLATE NOCASE);
      CREATE INDEX ix_symbols_name ON symbols(name COLLATE NOCASE);
      INSERT INTO files VALUES (1, 'Z/IHandler.cs', 'csharp'), (2, 'Z/Handle.cs', 'csharp'),
        (3, 'Extensions.cs', 'csharp'), (4, 'Extensions.ts', 'typescript'), (5, 'Other.cs', 'csharp');
      INSERT INTO symbols VALUES (1, 'IHandler', 'interface'), (2, 'Handle', 'record'),
        (3, 'Handle', 'method'), (4, 'Pick', 'method'), (5, 'pick', 'method');`);
    const file = db.prepare("INSERT INTO files VALUES (?, ?, 'csharp')");
    const symbol = db.prepare("INSERT INTO symbols VALUES (?, ?, 'method')");
    for (let i = 0; i < 310; i++) {
      file.run(i + 10, `A/Handler${i}.cs`);
      symbol.run(i + 10, 'Handle');
      symbol.run(i + 10, `Unique${i}`);
    }
    for (let i = 0; i < 12; i++) symbol.run(3, 'Pick');
    for (let i = 0; i < 7; i++) symbol.run(i + 10, 'Pick');
    const paths = selectCSharpContextPaths(db, ['Handle', 'Pick', 'IHandler']);
    assert.deepEqual([...paths], ['Z/Handle.cs', 'Z/IHandler.cs',
      ...Array.from({ length: 7 }, (_, i) => `A/Handler${i}.cs`), 'Extensions.cs']);

    // A caller does not mention the class containing a ToQuery extension.
    for (let i = 0; i < 30; i++) symbol.run(i + 10, 'ToQuery');
    db.exec(`INSERT INTO typed_edges VALUES (10, 'declared-namespace', 'Admin.Mappings'),
      (11, 'declared-namespace', 'Admin.Controllers'), (12, 'declared-namespace', 'admin.mappings'),
      (13, 'namespace-import', 'Admin.Mappings'), (14, 'declared-namespace', 'Unrelated.Mappings')`);
    const source = 'using global::Admin.Mappings; namespace Admin.Controllers; class Controller { void Run() => query.ToQuery(); }';
    assert.deepEqual([...selectCSharpContextPaths(db, ['ToQuery'], [{ text: source }])],
      ['A/Handler0.cs', 'A/Handler1.cs']);

    // A whole batch of distinct method hits must still yield to a later type.
    const ids = [...Array.from({ length: 400 }, (_, i) => `Unique${i}`), 'IHandler'];
    const acrossBatches = [...selectCSharpContextPaths(db, ids)];
    assert.equal(acrossBatches[0], 'Z/IHandler.cs');
    assert.equal(acrossBatches.length, 300);
  } finally { db.close(); }
});

test('graph tasks start immediately and a synchronous failure drains pending checks', async () => {
  const events = [];
  let release;
  const pending = inputs.joinGraphTasks(
    () => inputs.joinGraphTasks(() => new Promise(resolve => {
      events.push('git');
      release = () => { events.push('finished'); resolve(); };
    })),
    () => { events.push('ownership'); throw new Error('drift'); });
  assert.deepEqual(events, ['git', 'ownership']);
  const checked = assert.rejects(pending, error => {
    assert.deepEqual(events, ['git', 'ownership', 'finished']);
    return error.message === 'drift';
  });
  await new Promise(resolve => setImmediate(resolve));
  release();
  await checked;
});

test('catalogues overlap incremental parsers and retain the same results as bounded serial builds', async () => {
  for (const overlap of [true, false]) {
    const events = [];
    const task = name => async sent => {
      events.push(name);
      if (sent) {
        await new Promise(resolve => setImmediate(resolve));
        events.push(name + '-sent');
        sent();
      }
      await new Promise(resolve => setImmediate(resolve));
      events.push(name + '-done');
      return name;
    };
    const result = await inputs.prepareGraphProjections({
      documentation: task('docs'), csharp: task('cs'), typescript: task('ts'),
      stageCatalogs: () => events.push('catalogs'), overlap,
    });
    assert.deepEqual(result, ['docs', 'cs', 'ts']);
    assert.deepEqual(events, overlap
      ? ['docs', 'cs', 'ts', 'docs-done', 'cs-sent', 'ts-sent', 'catalogs', 'cs-done', 'ts-done']
      : ['docs', 'cs', 'docs-done', 'cs-done', 'ts', 'ts-done', 'catalogs']);
  }
});

test('bulk builds drain concurrent parsers and check the snapshot before the first write', async () => {
  const events = [];
  const task = name => async () => {
    events.push(name);
    await new Promise(resolve => setImmediate(resolve));
    events.push(name + '-done');
    return name;
  };
  const prepare = beforeBulkWrite => inputs.prepareGraphProjections({
    documentation: task('docs'), csharp: task('cs'), typescript: task('ts'),
    stageCatalogs: () => events.push('write'), beforeBulkWrite,
  });
  const result = await prepare(async () => { events.push('check'); });
  assert.deepEqual(result, ['docs', 'cs', 'ts']);
  assert.deepEqual(events, ['docs', 'cs', 'ts', 'docs-done', 'cs-done', 'ts-done', 'check', 'write']);
  events.length = 0;
  await assert.rejects(prepare(async () => { throw new Error('snapshot changed'); }), /snapshot changed/);
  assert.equal(events.includes('write'), false);
  assert.equal(events.at(-1), 'ts-done');
});

test('an overlapping parser failure drains siblings before the writer rolls back staged catalogues', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE catalog(value TEXT)');
    let observed;
    await assert.rejects(inputs.prepareGraphProjections({
      documentation: async () => [],
      stageCatalogs: () => db.exec("BEGIN IMMEDIATE; INSERT INTO catalog VALUES ('pending')"),
      csharp: async () => { throw new Error('parser failure'); },
      typescript: async sent => {
        sent();
        await new Promise(resolve => setImmediate(resolve));
        observed = db.prepare('SELECT value FROM catalog').get()?.value;
      },
      overlap: true,
    }), /parser failure/);
    assert.equal(observed, 'pending');
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT value FROM catalog').get(), undefined);
  } finally { db.close(); }
});

test('dirty snapshot hashing preserves raw bytes, ordinal path order and edits across reads', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-dirty-digests-'));
  try {
    const paths = ['a.cs', 'z.bin', 'ё.txt', 'Missing.cs', 'a.cs/was-file',
      ...Array.from({ length: 12 }, (_, i) => 'probe-' + i)].sort();
    const files = new Map(paths.filter(path => path !== 'Missing.cs' && !path.includes('/'))
      .map(path => [path, Buffer.from(path)]));
    files.set('a.cs', Buffer.alloc(2 * 1024 * 1024 + 17, 0xff));
    files.set('z.bin', Buffer.alloc(0));
    const time = new Date('2020-01-01T00:00:00Z');
    const status = paths.map(path => ' M ' + path + '\0').join('');
    let previous;
    for (const byte of [255, 254]) {
      // A changed byte near the end must survive the same-size, same-time edit.
      files.get('a.cs')[2 * 1024 * 1024] = byte;
      const expected = createHash('sha256').update('head').update(status);
      for (const path of paths) {
        const data = files.get(path);
        if (data) {
          writeFileSync(join(root, path), data);
          utimesSync(join(root, path), time, time);
        }
        expected.update(path).update(data ? createHash('sha256').update(data).digest() : '<missing>');
      }
      const actual = inputs.changeSetFingerprint(root, 'head', status, paths);
      assert.equal(actual, expected.digest('hex'));
      assert.notEqual(actual, previous);
      previous = actual;
    }
    assert.equal(inputs.changeSetFingerprint(root, 'head', '', []),
      createHash('sha256').update('head').digest('hex'));
    assert.throws(() => inputs.changeSetFingerprint(root, 'head', '', ['bad\0path']), { code: 'ERR_INVALID_ARG_VALUE' });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a rolled-back graph build may retry once only after the snapshot stabilizes', async () => {
  assert.equal(typeof inputs.buildStableSnapshot, 'function');
  const signal = new AbortController().signal;
  const conflict = Object.assign(new Error('concurrent source edit'), { code: 'WIKI_SNAPSHOT_CHANGED', fingerprint: 'B' });
  let calls = 0;
  const settled = { fingerprint: 'B', head: 'new', changedPaths: ['Moved.cs'], untrackedPaths: ['Moved.cs'] };
  const run = () => inputs.buildStableSnapshot(async snapshot => {
    if (++calls === 1) {
      assert.equal(snapshot, undefined);
      throw conflict;
    }
    assert.equal(snapshot, settled);
    return { changeSetFingerprint: 'B' };
  }, async () => settled, signal);
  assert.equal((await run()).changeSetFingerprint, 'B');
  assert.equal(calls, 2);
  for (const [error, after, expected] of [[conflict, 'B', 2], [conflict, 'C', 1],
    [new Error('bad index'), 'B', 1], [Object.assign(new Error(), conflict, { rollbackError: 'busy' }), 'B', 1]]) {
    calls = 0;
    await assert.rejects(inputs.buildStableSnapshot(async () => { calls++; throw error; }, async () => ({ fingerprint: after }), signal),
      e => e === error);
    assert.equal(calls, expected);
  }
});

test('tracked names are reusable only while the same ordinary Git index survives status', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-git-index-'));
  const index = join(root, '.git/index');
  let reads = 0;
  const list = async () => { reads++; return 'sample.cs\0'; };
  try {
    writeFileSync(join(root, '.git'), 'gitdir: linked');
    assert.equal(await inputs.prefetchTrackedPaths(root, list, {}), undefined);
    rmSync(join(root, '.git'));
    mkdirSync(join(root, '.git'));
    writeFileSync(index, 'index');
    for (const key of ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE']) {
      assert.equal(await inputs.prefetchTrackedPaths(root, list, { [key]: 'elsewhere' }), undefined);
    }
    assert.equal(reads, 0);
    const stable = await inputs.prefetchTrackedPaths(root, list, {});
    assert.equal(stable(), 'sample.cs\0');
    writeFileSync(index + '.lock', 'other');
    renameSync(index + '.lock', index);
    assert.equal(stable(), undefined);
    const replaceDuringRead = () => {
      writeFileSync(index + '.lock', 'fresh');
      renameSync(index + '.lock', index);
    };
    const raced = await inputs.prefetchTrackedPaths(root, async () => {
      replaceDuringRead();
      return 'obsolete.cs\0';
    }, {});
    assert.equal(raced?.(), undefined);
    const fail = async () => { throw new Error('ls-files failed'); };
    await assert.rejects(inputs.prefetchTrackedPaths(root, fail, {}), /ls-files failed/);
    assert.equal(await inputs.prefetchTrackedPaths(root, async () => {
      replaceDuringRead();
      return fail();
    }, {}), undefined);
    const replaced = await inputs.prefetchTrackedPaths(root, list, {});
    rmSync(index);
    assert.equal(replaced(), undefined);
    assert.equal(reads, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function withPublicationFixture(check) {
  const root = mkdtempSync(join(tmpdir(), 'wiki-checkpoint-'));
  const tools = join(root, '.llm-wiki/tools');
  const graph = join(root, '.artifacts/llm-wiki/code-graph/code-graph.sqlite');
  const run = (file, args = [], enabled = true) => execFileSync(process.execPath, [join(tools, file), ...args], {
    cwd: root, encoding: 'utf8', timeout: 30000, stdio: 'pipe',
    env: { ...process.env, FOODDIARY_MCP_IDLE_CHECKPOINT: enabled ? '1' : '0' },
  });
  try {
    mkdirSync(tools, { recursive: true });
    mkdirSync(join(root, '.llm-wiki/policies'));
    for (const file of readdirSync(import.meta.dirname)) {
      if (/^(?:code-graph.*|wiki-markdown-links)\.mjs$/.test(file) && !file.endsWith('.test.mjs')) {
        copyFileSync(join(import.meta.dirname, file), join(tools, file));
      }
    }
    writeFileSync(join(root, '.llm-wiki/policies/context-search-ranking.json'), '{"schemaVersion":1}');
    writeFileSync(join(root, '.gitignore'), '.artifacts/\n.llm-wiki/tools/\n');
    writeFileSync(join(root, 'Source.ps1'), 'function Get-First {}');
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Wiki test', '-c', 'user.email=wiki@example.invalid', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '-m', 'initial');
    check(root, graph, run);
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('small edits keep unchanged rows and match a clean projection including duplicate edges and evidence', () => {
  withPublicationFixture((root, graph, run) => {
    const source = join(root, 'Source.ps1');
    const page = join(root, 'Page.html');
    const project = join(root, 'App.csproj');
    const build = (...args) => JSON.parse(run('code-graph.mjs', ['build', '--reuse-current', ...args]));
    writeFileSync(source, 'function Get-First { OldWord KeepWord }');
    writeFileSync(page, '<fd-stable/><fd-stable/>\n<fd-old/>');
    writeFileSync(project, '<ProjectReference Include="Lib\\Keep.csproj"/>\n<ProjectReference Include="Old.csproj"/>');
    build();
    const db = new DatabaseSync(graph);
    try {
      const fileIds = () => db.prepare('SELECT id, path FROM files ORDER BY path').all();
      const ids = fileIds();
      assert.ok(['Source.ps1', 'Page.html', 'App.csproj'].every(path => ids.some(row => row.path === path)));
      db.exec(`CREATE TABLE audit(name TEXT);
        CREATE TRIGGER deleted_symbol AFTER DELETE ON symbols BEGIN INSERT INTO audit VALUES ('symbol'); END;
        CREATE TRIGGER deleted_ref AFTER DELETE ON project_references BEGIN INSERT INTO audit VALUES (OLD.target_path); END;
        CREATE TRIGGER deleted_token AFTER DELETE ON file_tokens BEGIN INSERT INTO audit VALUES (OLD.token); END;
        CREATE TRIGGER deleted_edge AFTER DELETE ON typed_edges BEGIN INSERT INTO audit VALUES (OLD.target); END;`);
      writeFileSync(source, 'function Get-First { NewWord KeepWord }');
      writeFileSync(page, '<fd-stable/><fd-stable/>\n<fd-new/>');
      // Same normalized key, different evidence.
      writeFileSync(project, '<ProjectReference Include="Lib/Keep.csproj"/>\n<ProjectReference Include="New.csproj"/>');
      assert.equal(build().updated, 3);
      assert.deepEqual(fileIds(), ids);
      const deleted = db.prepare('SELECT name FROM audit').all().map(row => row.name);
      assert.ok(deleted.includes('OldWord') && deleted.includes('fd-old'));
      assert.ok(!deleted.some(name => ['symbol', 'KeepWord', 'fd-stable'].includes(name)));
      assert.equal(deleted.filter(name => name === 'Lib/Keep.csproj').length, 1);
      writeFileSync(source, '\nfunction Get-Second {}\nfunction Get-Second {}');
      writeFileSync(page, '\n<fd-stable/><fd-stable/>');
      build();
      const read = () => ['symbols', 'file_tokens', 'typed_edges', 'project_references'].map(table =>
        db.prepare(`SELECT f.path, t.* FROM ${table} t JOIN files f ON t.file_id=f.id`).all()
          .map(({ file_id, id, ...row }) => JSON.stringify(row)).sort());
      const incremental = read();
      build('--force');
      assert.deepEqual(read(), incremental);
      rmSync(page);
      build();
      assert.deepEqual(fileIds().map(row => row.path), ids.map(row => row.path).filter(path => path !== 'Page.html'));
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally { db.close(); }
  });
});

test('an implicit refresh can read a verified publication while the next writer holds the lock', () => {
  withPublicationFixture((root, graph, run) => {
    const first = JSON.parse(run('code-graph.mjs', ['build']));
    const lock = join(dirname(graph), 'build.lock');
    mkdirSync(lock);
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, token: 'writer' }));
    const writer = new DatabaseSync(graph);
    try {
      writer.exec("BEGIN IMMEDIATE; UPDATE metadata SET value='uncommitted' WHERE key='change_set_fingerprint'");
      const attempt = (...args) => spawnSync(process.execPath, [join(root, '.llm-wiki/tools/code-graph.mjs'),
        'build', '--reuse-current', ...args], { cwd: root, encoding: 'utf8', timeout: 30000,
        env: { ...process.env, LLM_WIKI_GRAPH_LOCK_TIMEOUT_MS: '0' } });
      const reader = attempt();
      assert.equal(reader.status, 0, 'verified WAL reader waited for the active writer: ' + reader.stderr);
      const result = JSON.parse(reader.stdout);
      assert.equal(result.reusedCurrent, true);
      assert.equal(result.changeSetFingerprint, first.changeSetFingerprint);
      assert.equal(result.graphDependencyFingerprint, first.graphDependencyFingerprint);
      assert.match(attempt('--force').stderr, /Timed out waiting for code graph build lock/);
      const sidecar = join(dirname(graph), 'code-graph.fingerprint');
      writeFileSync(sidecar, 'stale');
      assert.match(attempt().stderr, /Timed out waiting for code graph build lock/);
      writeFileSync(sidecar, first.graphDependencyFingerprint);
      writeFileSync(join(root, 'Source.ps1'), 'function Get-Second {}');
      assert.match(attempt().stderr, /Timed out waiting for code graph build lock/);
      assert.equal(JSON.parse(readFileSync(join(lock, 'owner.json'))).token, 'writer');
    } finally { writer.close(); }
  });
});

test('MCP publishes a durable WAL snapshot before passive maintenance and keeps the last reader safe', () => {
  withPublicationFixture((root, graph, run) => {
    const checkpoint = () => run('code-graph-checkpoint.mjs');
    checkpoint();
    assert.equal(existsSync(graph), false);
    const build = (enabled = true) => JSON.parse(run('code-graph.mjs', ['build', '--reuse-current'], enabled));
    assert.equal(build().checkpointRequested, undefined);
    // Cross the normal SQLite auto-checkpoint threshold without generating a large Git fixture.
    const setup = new DatabaseSync(graph);
    setup.exec(`CREATE TABLE padding(id INTEGER PRIMARY KEY, data BLOB);
      CREATE TRIGGER large_update AFTER UPDATE OF content_hash ON files BEGIN
        INSERT INTO padding(data) VALUES (zeroblob(5000000)); END;`);
    setup.close();
    const reader = new DatabaseSync(graph, { readOnly: true });
    try {
      const count = () => reader.prepare('SELECT count(*) n FROM padding').get().n;
      assert.equal(count(), 0);
      const before = readFileSync(graph);
      writeFileSync(join(root, 'Source.ps1'), 'function Get-Second {}');
      const result = build();
      assert.equal(result.checkpointRequested, true);
      assert.equal(count(), 1);
      assert.ok(before.equals(readFileSync(graph)), 'foreground copied pages back to main database');
      assert.equal(build().reusedCurrent, true);
      checkpoint();
      assert.ok(!before.equals(readFileSync(graph)));
      assert.equal(count(), 1);
      reader.exec('BEGIN');
      assert.equal(count(), 1);
      writeFileSync(join(root, 'Source.ps1'), 'function Get-Third {}');
      assert.equal(build().checkpointRequested, true);
      checkpoint();
      assert.equal(count(), 1);
      reader.exec('COMMIT');
      assert.equal(count(), 2);
      checkpoint();
      writeFileSync(join(root, 'Source.ps1'), 'function Get-Fourth {}');
      assert.equal(build(false).checkpointRequested, undefined);
      assert.equal(count(), 3);
      const sidecar = join(dirname(graph), 'code-graph.fingerprint');
      const original = readFileSync(sidecar, 'utf8');
      const publication = () => reader.prepare("SELECT value FROM metadata WHERE key='published_graph_dependency_fingerprint'").get().value;
      const symbol = () => reader.prepare('SELECT name FROM symbols').get().name;
      const control = new DatabaseSync(graph);
      try {
        control.exec(`DROP TRIGGER large_update;
          CREATE TRIGGER abort_publication BEFORE INSERT ON metadata
          WHEN NEW.key='published_graph_dependency_fingerprint'
          BEGIN SELECT RAISE(ABORT, 'publication rejected'); END;`);
        writeFileSync(join(root, 'Source.ps1'), 'function Get-Fifth {}');
        assert.throws(() => build(), /publication rejected/);
        assert.equal(symbol(), 'Get-Fourth');
        assert.equal(publication(), original.trim());
        assert.equal(readFileSync(sidecar, 'utf8'), original);
        control.exec('DROP TRIGGER abort_publication');
      } finally { control.close(); }

      // A sidecar failure happens after the database commit. Even if the old
      // sidecar comes back, a waiter must validate the projection again.
      rmSync(sidecar);
      mkdirSync(sidecar);
      assert.throws(() => run('code-graph.mjs', ['build']), /EISDIR|EPERM|EACCES/);
      assert.equal(symbol(), 'Get-Fifth');
      assert.notEqual(publication(), original.trim());
      rmSync(sidecar, { recursive: true });
      writeFileSync(sidecar, original);
      assert.notEqual(build().reusedCurrent, true);
      assert.equal(readFileSync(sidecar, 'utf8').trim(), publication());
      assert.equal(build().reusedCurrent, true);
      assert.equal(reader.prepare('PRAGMA quick_check').get().quick_check, 'ok');
    } finally { reader.close(); }
  });
});

test('the graph writer inventories new sources, documentation and projects again after rollback', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-retry-inventory-'));
  const tools = join(root, '.llm-wiki/tools');
  try {
    mkdirSync(tools, { recursive: true });
    mkdirSync(join(root, '.llm-wiki/policies'));
    writeFileSync(join(root, '.llm-wiki/policies/context-search-ranking.json'), '{"schemaVersion":1}');
    for (const file of readdirSync(import.meta.dirname)) {
      if (/^(?:code-graph.*|wiki-markdown-links)\.mjs$/.test(file) && !file.endsWith('.test.mjs')) {
        copyFileSync(join(import.meta.dirname, file), join(tools, file));
      }
    }
    mkdirSync(join(root, 'Moved'));
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'Tracked.ps1'), 'function Get-Tracked {}');
    writeFileSync(join(root, 'Moved/New.ps1'), 'function New-Sample {}');
    writeFileSync(join(root, 'Moved/Новый файл.ps1'), 'function Get-New {}');
    writeFileSync(join(root, 'Moved/FoodDiary.Modules.Sample.Application.csproj'), '<Project />');
    writeFileSync(join(root, 'docs/new.md'), '# Newly added');
    mkdirSync(join(root, 'FoodDiary.Sample'));
    mkdirSync(join(root, 'infra/observability'), { recursive: true });
    const operationalFiles = {
      'FoodDiary.Sample/Dockerfile': 'FROM sample AS build\nENV OPTION=NeverIndexThis\n',
      'infra/observability/probe.py': 'async def run_probe():\n    return "NeverIndexThis"\n',
      'infra/observability/test_probe.py': 'def test_probe(): pass\n',
      'Moved/Dockerfile': 'FROM ignored AS not_selected',
      'Moved/private.py': 'def not_selected(): pass',
    };
    for (const [path, text] of Object.entries(operationalFiles)) writeFileSync(join(root, path), text);
    // Make the first Git inventory obsolete before the final snapshot, deterministically.
    // The real writer still builds the SQLite projection, rolls back and retries.
    const script = `
      import childProcess from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      const paths = ['Moved/FoodDiary.Modules.Sample.Application.csproj', 'Moved/New.ps1', 'Moved/Новый файл.ps1', 'docs/new.md'];
      paths.push(...${JSON.stringify(Object.keys(operationalFiles))});
      const audit = process.argv[1] === 'audit';
      const moving = process.argv[1] === 'moving';
      let snapshots = 0;
      let changed = false;
      childProcess.execFileSync = (command, args) => {
        if (command === 'git' && args.includes('rev-parse')) return 'a'.repeat(40);
        if (command === 'git' && args.includes('status')) {
          if (!args.includes('--untracked-files=all')) throw new Error('Incomplete status inventory');
          if (++snapshots === 4 && moving) paths.push('Late.ps1');
          return 'R  Tracked.ps1\\0Old.ps1\\0 D Deleted.ps1\\0' + (changed ? paths.map(p => '?? ' + p + '\\0').join('') : '');
        }
        if (command === 'git' && args.includes('ls-files')) {
          if (args.includes('--others') !== audit) throw new Error('Unexpected untracked scan');
          changed = true;
          return [...(audit ? paths : []), 'Deleted.ps1', 'Tracked.ps1'].join('\\0');
        }
        throw new Error('Unexpected fixture subprocess: ' + command);
      };
      childProcess.execFile = (command, args, options, done) => done(null, childProcess.execFileSync(command, args));
      syncBuiltinESMExports();
      process.argv = [process.execPath, 'code-graph.mjs', audit ? 'ownership-audit' : 'build'];
      await import('./.llm-wiki/tools/code-graph.mjs');
      if (!audit && snapshots !== 4) throw new Error('Expected initial, changed, settled and final Git snapshots');
    `;
    const run = action => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, action],
      { cwd: root, timeout: 15000, encoding: 'utf8' }));
    const build = run('build');
    assert.deepEqual(run('audit'), build.ownership);
    assert.equal(build.verifiedDirtyFiles, 7);
    // The settled state starts the retry. A second edit before its final
    // status must roll back and surface the code understood by MCP.
    const moving = spawnSync(process.execPath, ['--input-type=module', '-e', script, 'moving'],
      { cwd: root, timeout: 15000, encoding: 'utf8' });
    assert.equal(moving.status, 1);
    assert.match(moving.stderr, /WIKI_SNAPSHOT_CHANGED:/);
    const db = new DatabaseSync(join(root, '.artifacts/llm-wiki/code-graph/code-graph.sqlite'), { readOnly: true });
    try {
      const receipt = db.prepare("SELECT value FROM metadata WHERE key='published_graph_dependency_fingerprint'").get().value;
      assert.equal(build.graphDependencyFingerprint, receipt);
      assert.equal(readFileSync(join(root, '.artifacts/llm-wiki/code-graph/code-graph.fingerprint'), 'utf8').trim(), receipt);
      assert.deepEqual(db.prepare('SELECT path FROM files ORDER BY id').all().map(row => row.path),
        ['Moved/FoodDiary.Modules.Sample.Application.csproj', 'Moved/New.ps1', 'Moved/Новый файл.ps1',
          'FoodDiary.Sample/Dockerfile', 'infra/observability/probe.py', 'infra/observability/test_probe.py', 'Tracked.ps1']);
      assert.equal(db.prepare("SELECT is_test FROM context_search_features WHERE path='infra/observability/test_probe.py'").get()?.is_test, 1);
      assert.equal(db.prepare("SELECT COUNT(*) n FROM context_search WHERE context_search MATCH 'NeverIndexThis'").get().n, 0);
      assert.deepEqual(db.prepare("SELECT name FROM symbols WHERE name IN ('build','run_probe') ORDER BY name").all().map(row => row.name),
        ['build', 'run_probe']);
      assert.equal(db.prepare("SELECT module FROM context_search_features WHERE path='Moved/New.ps1'").get()?.module, 'Sample');
      assert.equal(db.prepare("SELECT record_type FROM context_search WHERE path='docs/new.md'").get()?.record_type, 'documentation');
    } finally { db.close(); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('frontend context only includes client assets and bounds selectors and translation keys', () => {
  const client = 'FoodDiary.Web.Client/';
  assert.equal(frontendResourceKind(client + 'src/card.component.scss'), 'scss');
  assert.equal(frontendResourceKind(client + 'e2e/support/openapi-fixtures.d.mts'), 'typescript');
  for (const locale of ['en', 'ru']) {
    assert.equal(frontendResourceKind(client + 'assets/i18n/' + locale + '/app.json'), 'localization');
    assert.equal(frontendResourceKind(client + 'assets/i18n/' + locale + '.json'), null);
  }
  for (const other of ['external/app.scss', 'scripts/tools.mts', client + 'assets/i18n/other/core.json', client + 'assets/app.json']) {
    assert.equal(frontendResourceKind(other), null);
  }
  assert.equal(frontendResourceTerms('scss', '.meal-card { .meal-card { color: red; } }'), 'meal-card');
  assert.equal(frontendResourceTerms('localization', '{"MEALS":{"ADD_MEAL":"Добавить"}}'), 'MEALS ADD_MEAL');
  const keys = Array.from({ length: 5000 }, (_, i) => 'key' + i);
  assert.equal(frontendResourceTerms('scss', keys.map(key => '.' + key).join(' ')).split(' ').length, 256);
  assert.equal(frontendResourceTerms('localization', JSON.stringify(Object.fromEntries(keys.map(key => [key, 1])))).split(' ').length, 4096);
});

const hash = text => createHash('sha256').update(text).digest('hex');
const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });

function serialReference(paths, files, previousFiles, dirtyPaths, force = false, skipRead = () => false) {
  const result = { knownPaths: new Set(), candidates: [], scanned: 0, unchanged: 0, verifiedDirtyFiles: 0 };
  for (const path of new Set(paths)) {
    const file = files.get(path);
    if (!file) continue;
    result.knownPaths.add(path);
    if (skipRead(path)) continue;
    const prior = previousFiles.get(path);
    const metadataMatches = prior && prior.size === file.stat.size && Math.abs(prior.mtime_ms - file.stat.mtimeMs) < 0.001;
    if (!force && metadataMatches && !dirtyPaths.has(path)) { result.unchanged++; continue; }
    const contentHash = hash(file.text);
    if (dirtyPaths.has(path)) result.verifiedDirtyFiles++;
    if (!force && prior && prior.content_hash === contentHash) {
      if (!metadataMatches) {
        result.scanned++;
        result.candidates.push({ path, stat: file.stat, prior, text: null, contentHash, metadataOnly: true });
      }
      result.unchanged++;
      continue;
    }
    result.scanned++;
    result.candidates.push({ path, stat: file.stat, prior, text: file.text, contentHash, metadataOnly: false });
  }
  return result;
}

test('bounded input reads preserve every serial candidate and counter in inventory order', async () => {
  const paths = ['new.cs', 'unchanged.cs', 'same-content.cs', 'dirty.cs', 'deleted.cs', 'Юникод с пробелами.cs', 'frontend.ts', 'new.cs'];
  const files = new Map([...new Set(paths)].filter(path => path !== 'deleted.cs').map((path, index) =>
    [path, { text: index === 3 ? 'public class Bravo {}' : 'public class Alpha {}', stat: { size: 21, mtimeMs: index + 1 } }]));
  const previousFiles = new Map([
    ['unchanged.cs', { id: 1, size: 21, mtime_ms: 2, content_hash: hash('public class Alpha {}') }],
    ['same-content.cs', { id: 2, size: 21, mtime_ms: 0, content_hash: hash('public class Alpha {}') }],
    ['dirty.cs', { id: 3, size: 21, mtime_ms: 4, content_hash: hash('public class Alpha {}') }],
  ]);
  const dirtyPaths = new Set(['dirty.cs', 'same-content.cs']);
  const completed = [];
  const fileSystem = {
    stat: async path => {
      const relative = paths.find(value => path.endsWith(value));
      await new Promise(resolve => setTimeout(resolve, relative === paths[0] ? 12 : 1));
      completed.push(relative);
      const file = files.get(relative);
      if (!file) throw missing();
      return file.stat;
    },
    readFile: async (path, encoding) => {
      assert.equal(encoding, 'utf8');
      const relative = paths.find(value => path.endsWith(value));
      return files.get(relative).text;
    },
  };
  for (const force of [false, true]) {
    for (const skipRead of [() => false, path => path.endsWith('.ts')]) {
      const actual = await collectGraphInputs({ repositoryRoot: '/', paths, previousFiles, dirtyPaths, force, skipRead, concurrency: 3, fileSystem });
      assert.deepEqual(actual, serialReference(paths, files, previousFiles, dirtyPaths, force, skipRead));
    }
  }
  assert.notEqual(completed[0], paths[0], 'fixture must finish out of order');
});

test('local stat threads preserve file order, timestamps, dirty reads and missing paths', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-inventory-'));
  try {
    const names = ['new.cs', 'Путь с пробелами.cs', 'clean.cs', 'stamp.cs', 'skip.ts'];
    const previousFiles = new Map();
    for (const path of names) {
      const file = join(root, path);
      writeFileSync(file, 'test');
      utimesSync(file, 1711111111, 1711111111.123456);
      const stat = statSync(file);
      if (path !== 'new.cs') previousFiles.set(path, {
        size: stat.size, mtime_ms: path === 'stamp.cs' ? 0 : stat.mtimeMs, content_hash: hash('test'),
      });
    }
    const dirty = names[1];
    const options = { repositoryRoot: root, previousFiles, dirtyPaths: new Set([dirty]), skipRead: p => p.endsWith('.ts'),
      paths: ['missing.cs', ...names, 'clean.cs/child.cs', 'new.cs'] };
    const comparable = result => ({ ...result, knownPaths: [...result.knownPaths],
      candidates: result.candidates.map(({ stat: { size, mtimeMs }, ...item }) => ({ ...item, size, mtimeMs })) });
    for (const text of ['next', 'same']) {
      const file = join(root, dirty);
      writeFileSync(file, text);
      utimesSync(file, 1711111111, 1711111111.123456);
      const baseline = await collectGraphInputs(options);
      const parallel = await collectGraphInputs({ ...options, statThreads: 3 });
      assert.deepEqual(comparable(parallel), comparable(baseline));
      assert.equal(parallel.candidates[1].text, text);
      assert.equal(parallel.candidates[2].metadataOnly, true);
      assert.equal(parallel.verifiedDirtyFiles, 1);
    }
    await assert.rejects(collectGraphInputs({ ...options, statThreads: 2, paths: ['clean.cs', 'bad\0path'] }),
      error => error.code === 'ERR_INVALID_ARG_VALUE');
    await assert.rejects(collectGraphInputs({ ...options, statThreads: 3, concurrency: 2 }), /concurrency/);
    const input = `
      import { collectGraphInputs } from ${JSON.stringify(new URL('./code-graph-inputs.mjs', import.meta.url).href)};
      const result = await collectGraphInputs({ repositoryRoot: process.cwd(), paths: ['clean.cs'],
        previousFiles: new Map(), dirtyPaths: new Set(), statThreads: 2 });
      console.log(result.candidates[0].text);
    `;
    assert.equal(execFileSync(process.execPath, ['--input-type=module'], { input, cwd: root, encoding: 'utf8' }).trim(), 'test');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('stat threads are reserved for large local Windows updates', () => {
  const { inventoryThreads } = inputs;
  assert.equal(inventoryThreads(8191, false, 'win32', {}), 0);
  assert.equal(inventoryThreads(9000, true, 'win32', {}), 0);
  assert.equal(inventoryThreads(9000, false, 'linux', {}), 0);
  for (const key of ['CI', 'LLM_WIKI_SMOKE_MAX_CONCURRENCY', 'LLM_WIKI_READ_ONLY_SOURCE_ROOT']) {
    assert.equal(inventoryThreads(9000, false, 'win32', { [key]: '1' }), 0);
  }
  assert.ok(inventoryThreads(9000, false, 'win32', {}) <= 8);
});

test('dirty same-size and same-time edits are read again in each pass; clean metadata avoids reading', async () => {
  const previousFiles = new Map([['file.cs', { size: 4, mtime_ms: 1, content_hash: hash('two!') }]]);
  let text = 'six!';
  let reads = 0;
  const common = { repositoryRoot: '/', paths: ['file.cs'], previousFiles, fileSystem: {
    stat: async () => ({ size: 4, mtimeMs: 1 }),
    readFile: async () => { reads++; return text; },
  } };
  assert.equal((await collectGraphInputs({ ...common, dirtyPaths: new Set() })).unchanged, 1);
  assert.equal(reads, 0);
  for (text of ['six!', 'ten!']) {
    const result = await collectGraphInputs({ ...common, dirtyPaths: new Set(['file.cs']) });
    assert.equal(result.verifiedDirtyFiles, 1);
    assert.equal(result.candidates[0].contentHash, hash(text));
    assert.equal(result.candidates[0].text, text);
  }
  assert.equal(reads, 2);
});

test('input workers are bounded and a failure drains pending reads before rejection', async () => {
  let active = 0;
  let maximum = 0;
  let reads = 0;
  const failure = new Error('read failed');
  const fileSystem = {
    stat: async () => ({ size: 1, mtimeMs: 1 }),
    readFile: async () => {
      const number = reads++;
      active++;
      maximum = Math.max(maximum, active);
      try {
        await new Promise(resolve => setTimeout(resolve, number === 0 ? 2 : 15));
        if (number === 0) throw failure;
        return 'x';
      } finally { active--; }
    },
  };
  await assert.rejects(collectGraphInputs({
    repositoryRoot: '/', paths: Array.from({ length: 50 }, (_, index) => index + '.cs'),
    previousFiles: new Map(), dirtyPaths: new Set(), concurrency: 4, fileSystem,
  }), error => error === failure);
  assert.equal(active, 0);
  assert.equal(maximum, 4);
  assert.equal(reads, 4, 'no new reads may be dispatched after a failure');
});

test('missing paths are omitted; filesystem failures and invalid bounds reject', async () => {
  const options = { repositoryRoot: '/', paths: ['missing.cs'], previousFiles: new Map(), dirtyPaths: new Set() };
  assert.deepEqual((await collectGraphInputs({ ...options, fileSystem: { stat: async () => { throw missing(); } } })).knownPaths, new Set());
  const failure = Object.assign(new Error('denied'), { code: 'EACCES' });
  await assert.rejects(collectGraphInputs({ ...options, fileSystem: { stat: async () => { throw failure; } } }), error => error === failure);
  for (const concurrency of [0, -1, 1.5, NaN]) await assert.rejects(collectGraphInputs({ ...options, concurrency }), /positive/);
  assert.equal((await collectGraphInputs({ ...options, paths: [] })).candidates.length, 0);
});

test('the real graph writer lock survives an awaited callback and releases on success and failure', async () => {
  const source = readFileSync(new URL('./code-graph.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('async function withBuildLock(');
  const end = source.indexOf('function isProcessAlive(', start);
  assert.ok(start >= 0 && end > start, 'writer lock must retain its asynchronous callback');
  const root = mkdtempSync(join(tmpdir(), 'wiki-async-writer-lock-'));
  const lock = join(root, '.artifacts/llm-wiki/code-graph/build.lock');
  const withLock = new Function('repositoryRoot', 'resolve', 'dirname', 'randomUUID', 'mkdirSync', 'writeFileSync',
    'readFileSync', 'rmSync', 'statSync', 'isProcessAlive', 'existsSync', source.slice(start, end) + '; return withBuildLock;')(
    root, resolve, dirname, randomUUID, mkdirSync, writeFileSync, readFileSync, rmSync, statSync, () => true, existsSync);
  try {
    let entered;
    let release;
    const started = new Promise(resolve => { entered = resolve; });
    const barrier = new Promise(resolve => { release = resolve; });
    const pending = withLock(async () => { entered(); await barrier; return 'completed'; });
    await started;
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(existsSync(lock), 'writer lock was released while input reads were pending');
    assert.equal(JSON.parse(readFileSync(join(lock, 'owner.json'), 'utf8')).pid, process.pid);
    const probes = [];
    const waiters = [1, 2].map(id => withLock(() => assert.fail('reused publication must not write'), undefined, undefined,
      () => {
        probes.push([id, existsSync(lock)]);
        return existsSync(lock) ? null : { id };
      }));
    release();
    assert.equal(await pending, 'completed');
    assert.deepEqual(await Promise.all(waiters), [{ id: 1 }, { id: 2 }]);
    assert.deepEqual(probes.filter(([, held]) => held).map(([id]) => id), [1, 2]);
    const writer = withLock(async () => 'newer');
    const misses = [];
    const missed = withLock(() => { assert.ok(existsSync(lock)); return 'repaired'; }, undefined, undefined,
      () => { misses.push(existsSync(lock)); return null; });
    await writer;
    assert.equal(await missed, 'repaired');
    assert.deepEqual(misses, [true, false]);
    assert.ok(!existsSync(lock));
    const failure = new Error('asynchronous input failure');
    await assert.rejects(withLock(async () => { await Promise.resolve(); throw failure; }), error => error === failure);
    assert.ok(!existsSync(lock));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
