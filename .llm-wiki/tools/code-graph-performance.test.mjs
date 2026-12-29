import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { searchContextBatch } from './code-graph-batch.mjs';
import { runGraphProcess } from './code-graph-process.mjs';
import { englishMorphologicalVariants } from './code-graph-query-terms.mjs';
import { findIdentityCandidates } from './code-graph-identity.mjs';
import { completeReadSubject, contextPathOwnership, exactFileIdentity, relatedComponentStyle } from './code-graph-path-layout.mjs';
import { createProjectOwnershipResolver, discoverProjectOwnership, projectOwnership, inspectProjectionOwnership, repairWikiReferences } from './code-graph-maintenance.mjs';

test('pass-local root lookup preserves first-match order, path normalization and unknown results', () => {
  const projects = discoverProjectOwnership([
    'Area/FoodDiary.Modules.Identity.Domain.csproj',
    'Area/Nested/FoodDiary.Modules.Identity.PersistenceModel.csproj',
    'Area/Nested/FoodDiary.Modules.Identity.Application.csproj',
    'AreaExtra/FoodDiary.Modules.Ai.Domain.csproj',
    'Unknown/Future.Component.csproj',
    'Юникод/FoodDiary.Modules.Ai.Domain.csproj',
  ]);
  for (const inventory of [projects, projects.toReversed(), []]) {
    const lookup = createProjectOwnershipResolver(inventory);
    for (const path of ['Area/Nested/Token.cs', 'AREA\\NESTED\\Token.cs', 'Area/Token.cs',
      'AreaExtra/Token.cs', 'AreaElse/Token.cs', 'Unknown/File.cs', 'ЮНИКОД/Файл.cs', '', 'NoMatch.cs']) {
      assert.strictEqual(lookup(path), projectOwnership(path, inventory));
      assert.strictEqual(lookup(path), projectOwnership(path, inventory));
    }
  }
  // Rootless projects and roots without a trailing slash keep legacy prefix semantics.
  const inventory = [{ root: 'area', project: 'prefix' }, { root: '', project: 'fallback' }];
  const lookup = createProjectOwnershipResolver(inventory);
  assert.strictEqual(lookup('AreaExtra/File.cs'), inventory[0]);
  assert.strictEqual(lookup('Unrelated.cs'), inventory[1]);
});

test('a new path does not probe every unrelated root and an earlier ancestor still wins', t => {
  const unrelated = Array.from({ length: 256 }, (_, i) => ({ root: `noise/${i}/` }));
  const roots = [...unrelated, { root: 'Area/Sub/Core/' }, { root: 'Area/' },
    { root: 'Area/Sub/' }, { root: 'AREA/SUB/CORE/' }, { root: '' }];
  const lookup = createProjectOwnershipResolver(roots);
  const startsWith = t.mock.method(String.prototype, 'startsWith');
  let actual;
  try {
    actual = lookup('AREA\\Sub\\Core\\New.cs');
  } finally {
    startsWith.mock.restore();
  }
  assert.strictEqual(actual, roots[256]);
  const probes = startsWith.mock.calls.filter(call => /^noise\//.test(call.arguments[0])).length;
  assert.ok(probes < unrelated.length, `probed all ${probes} unrelated roots for a single lookup`);
  for (const path of ['Area/Sub/Other.cs', 'Area/Sub/Core/More.cs', 'ArEa/Other.cs', '', 'Other.cs']) {
    assert.strictEqual(lookup(path), projectOwnership(path, roots));
  }
});

test('a fresh maintenance pass does not reuse matches or misses after a project move', () => {
  const db = new DatabaseSync(':memory:');
  const inventory = discoverProjectOwnership(['Original/FoodDiary.Modules.Identity.Domain.csproj']);
  const lookup = createProjectOwnershipResolver(inventory);
  assert.equal(lookup('Moved/Token.cs'), undefined);
  assert.strictEqual(lookup('Original/Token.cs'), inventory[0]);
  inventory[0].root = 'Moved/';
  try {
    db.exec(`CREATE TABLE context_search(path); CREATE TABLE context_search_features(context_rowid, module, layer);
      INSERT INTO context_search VALUES ('Moved/Token.cs');
      INSERT INTO context_search_features VALUES (1, 'other', 'other');`);
    assert.strictEqual(createProjectOwnershipResolver(inventory)('Moved/Token.cs'), inventory[0]);
    const result = inspectProjectionOwnership(db, inventory, true);
    assert.equal(result.repairedRecords, 1);
    assert.equal(inspectProjectionOwnership(db, inventory).fingerprint, result.fingerprint);
    inventory.splice(0, 1, ...discoverProjectOwnership(['Moved/FoodDiary.Modules.Ai.Application.csproj']));
    db.exec('BEGIN IMMEDIATE');
    assert.equal(inspectProjectionOwnership(db, inventory, true).repairedRecords, 1);
    assert.equal(db.prepare('SELECT module FROM context_search_features').get().module, 'Ai');
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT module FROM context_search_features').get().module, 'Identity');
    assert.equal(inspectProjectionOwnership(db, inventory, true).repairedRecords, 1);
    assert.deepEqual({ ...db.prepare('SELECT module,layer FROM context_search_features').get() }, { module: 'Ai', layer: 'application' });
  } finally { db.close(); }
});

test('ownership uses the search path and preserves ordered fingerprints with both SQLite row formats', () => {
  const db = new DatabaseSync(':memory:');
  const projects = discoverProjectOwnership(['Moved/FoodDiary.Modules.Identity.Domain.csproj']);
  // Older Node bindings only return keyed objects. Keep that route covered on newer runtimes too.
  const keyed = { prepare(sql) {
    const statement = db.prepare(sql);
    return { all: () => statement.all(), get: () => statement.get() };
  } };
  try {
    db.exec(`CREATE VIRTUAL TABLE context_search USING fts5(path);
      CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path, module, layer);
      INSERT INTO context_search VALUES ('Moved/Юзер.cs'), ('A.md'), ('A.md');
      INSERT INTO context_search_features VALUES
        (1,'Old/Юзер.cs','Old','other'), (2,'A.md','First','docs'), (3,'A.md','Second','docs');`);
    const fingerprint = (module, layer) => createHash('sha256').update(JSON.stringify([
      ['A.md', 'First', 'docs'], ['A.md', 'Second', 'docs'], ['Moved/Юзер.cs', module, layer],
    ])).digest('hex');
    const audit = inspectProjectionOwnership(db, projects);
    assert.deepEqual(inspectProjectionOwnership(keyed, projects), audit);
    assert.equal(audit.fingerprint, fingerprint('Old', 'other'));
    assert.equal(audit.findings[0].path, 'Moved/Юзер.cs');
    const repaired = inspectProjectionOwnership(db, projects, true);
    assert.equal(repaired.repairedRecords, 1);
    assert.equal(repaired.fingerprint, fingerprint('Identity', 'domain'));
    assert.equal(inspectProjectionOwnership(keyed, projects).fingerprint, repaired.fingerprint);
  } finally { db.close(); }
});

test('FTS ownership uses the actual path column and keeps collating ties in scan order', () => {
  const projects = discoverProjectOwnership(['New/FoodDiary.Modules.Identity.Domain.csproj']);
  for (const layout of ['kind, key, path, body', 'kind, path, key, body']) {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(`CREATE VIRTUAL TABLE context_search USING fts5(${layout});
        CREATE TABLE context_search_features(context_rowid INTEGER PRIMARY KEY, path, module, layer);`);
      const add = db.prepare("INSERT INTO context_search(path, key) VALUES (?, 'Wrong/key')");
      const feature = db.prepare("INSERT INTO context_search_features VALUES (?, 'Old/stale', ?, ?)");
      const rows = ['é.md', 'e\u0301.md', 'é.md', 'New/Юзер.cs', 'A.md'].map((path, i) => {
        add.run(path);
        feature.run(i + 1, String(i), 'legacy');
        return [path, String(i), 'legacy'];
      });
      const expected = () => createHash('sha256').update(JSON.stringify(
        [...rows].sort((a, b) => a[0].localeCompare(b[0])))).digest('hex');
      assert.equal(inspectProjectionOwnership(db, projects).fingerprint, expected());
      db.exec('BEGIN IMMEDIATE');
      const result = inspectProjectionOwnership(db, projects, true);
      assert.equal(result.repairedRecords, 1);
      rows[3] = [rows[3][0], 'Identity', 'domain'];
      assert.equal(result.fingerprint, expected());
      assert.equal(inspectProjectionOwnership(db, projects).findingCount, 0);
      db.exec('ROLLBACK');
      assert.equal(inspectProjectionOwnership(db, projects).findings[0].path, rows[3][0]);
    } finally { db.close(); }
  }
});

test('maintenance detects missing, orphaned and duplicate feature rows without pretending repair succeeded', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE context_search(path); CREATE TABLE context_search_features(context_rowid, module, layer);
      INSERT INTO context_search VALUES ('Modules/Identity/Domain/Token.cs'), ('Modules/Identity/Domain/User.cs');
      INSERT INTO context_search_features VALUES (2, 'Identity', 'domain'), (2, 'Identity', 'domain'), (99, 'Identity', 'domain');`);
    const result = inspectProjectionOwnership(db, discoverProjectOwnership(['Modules/Identity/Domain/FoodDiary.Modules.Identity.Domain.csproj']), true);
    assert.equal(result.unresolvedCount, 3);
    assert.equal(result.repairedRecords, 0);
    assert.deepEqual(result.findings.map(item => item.kind).sort(), ['duplicate-projection-features', 'missing-projection-features', 'orphan-projection-features']);
  } finally { db.close(); }
});

test('Markdown repair preserves literals and formatting while repairing real destination spans', () => {
  const literal = '[Example](../../src/Old.cs)';
  const preserved = ['```md\n' + literal + '\n```', '~~~~\n' + literal + '\n~~~~',
    '> ```md\n> ' + literal + '\n> ```', '    ' + literal, '`' + literal + '`',
    '``prefix `' + literal + '``', '<!-- ' + literal + ' -->', '<pre>' + literal + '</pre>', '\\[Example](../../src/Old.cs)'];
  const original = preserved.join('\r\n\r\n') + '\r\n😀 [real](../../src/Old.cs#section "title")\r\n[ref]: <../../src/Old File.cs> "title"\r\n[use][ref]\r\n';
  const result = repairWikiReferences(original, '.llm-wiki/system/example.md',
    new Map([['src/Old.cs', 'src/New.cs'], ['src/Old File.cs', 'src/New File.cs']]), new Set(['src/New.cs', 'src/New File.cs']));
  assert.equal(result.repaired, 2);
  for (const value of preserved) assert.ok(result.text.includes(value), value);
  assert.ok(result.text.includes('😀 [real](../../src/New.cs#section "title")\r\n'));
  assert.ok(result.text.includes('[ref]: <../../src/New%20File.cs> "title"\r\n'));
  const titleLiteral = `[real](../../src/Old.cs "${literal}")\n[ref]: ../../src/Old.cs "${literal}"\n`;
  const withTitles = repairWikiReferences(titleLiteral, '.llm-wiki/system/example.md',
    new Map([['src/Old.cs', 'src/New.cs']]), new Set(['src/New.cs']));
  assert.equal(withTitles.repaired, 2);
  assert.equal(withTitles.text.split(literal).length, 3);
});

test('Markdown repair leaves unterminated HTML and malformed reference definitions untouched', () => {
  const repair = text => repairWikiReferences(text, '.llm-wiki/system/example.md',
    new Map([['src/Old.cs', 'src/New.cs']]), new Set(['src/New.cs']));
  for (const tag of ['pre', 'script', 'style', 'code']) {
    const original = `<${tag}>\r\n[example](../../src/Old.cs)\r\n`;
    assert.equal(repair(original).text, original);
    assert.equal(repair(original).repaired, 0);
    assert.equal(repair(`${original}</${tag}>\n[real](../../src/Old.cs)`).repaired, 1);
  }
  for (const tail of [' garbage', ' "title" garbage', ' `garbage`', ' "unterminated']) {
    const original = `[ref]: ../../src/Old.cs${tail}\r\n[ref]\r\n`;
    assert.equal(repair(original).text, original);
    assert.equal(repair(original).repaired, 0);
  }
  for (const tail of ['', ' "title"', " 'title'", ' (title)']) {
    assert.equal(repair(`[ref]: ../../src/Old.cs${tail}\r\n[ref]\r\n`).repaired, 1);
  }
});

test('Wiki provenance repair only follows confirmed moves and preserves narrative', () => {
  const original = '---\r\nid: example\r\nsources:\r\n  - Modules/Old.cs\r\n  - missing.cs\r\n---\r\nOld behavior is unchanged. [Source](../../Modules/Old.cs#rule)\r\n';
  const result = repairWikiReferences(original, '.llm-wiki/system/example.md',
    new Map([['Modules/Old.cs', 'Modules/New.cs']]), new Set(['Modules/New.cs']));
  assert.equal(result.repaired, 2);
  assert.ok(result.text.includes('  - Modules/New.cs\r\n'));
  assert.ok(result.text.includes('[Source](../../Modules/New.cs#rule)'));
  assert.ok(result.text.includes('Old behavior is unchanged.'));
  assert.ok(result.text.includes('  - missing.cs'));
  assert.equal(result.findings.filter(item => !item.repairable).length, 1);
  assert.equal(repairWikiReferences(result.text, '.llm-wiki/system/example.md',
    new Map([['Modules/Old.cs', 'Modules/New.cs']]), new Set(['Modules/New.cs'])).repaired, 0);
});

test('self-maintenance discovers relocated project roots and repairs derived data idempotently', () => {
  const projects = discoverProjectOwnership([
    'Modules/Identity/Storage/FoodDiary.Modules.Identity.PersistenceModel.csproj',
    'Modules/Identity/Specs/FoodDiary.Modules.Identity.Domain.Tests.csproj',
    'Modules/NewOwner/Future/FoodDiary.Modules.NewOwner.FutureRole.csproj',
  ]);
  assert.equal(projectOwnership('Modules/Identity/Storage/TokenConfiguration.cs', projects).layer, 'persistence');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE context_search(path); CREATE TABLE context_search_features(context_rowid, module, layer);
      INSERT INTO context_search VALUES ('Modules/Identity/Storage/TokenConfiguration.cs');
      INSERT INTO context_search_features VALUES (1, 'Modules', 'other');`);
    const before = inspectProjectionOwnership(db, projects);
    assert.equal(before.findingCount, 2);
    assert.equal(db.prepare('SELECT layer FROM context_search_features').get().layer, 'other');
    const repaired = inspectProjectionOwnership(db, projects, true);
    assert.equal(repaired.repairedRecords, 1);
    assert.notEqual(before.fingerprint, repaired.fingerprint);
    assert.equal(inspectProjectionOwnership(db, projects).fingerprint, repaired.fingerprint);
    assert.equal(repaired.unresolvedCount, 1);
    assert.equal(db.prepare('SELECT module FROM context_search_features').get().module, 'Identity');
    assert.equal(inspectProjectionOwnership(db, projects, true).repairedRecords, 0);
    assert.equal(inspectProjectionOwnership(db, projects).findings[0].kind, 'unknown-project-role');
  } finally { db.close(); }
});

test('physical module ownership covers sibling layers, tests and misleading names', () => {
  for (const [root, layer] of Object.entries({ Application: 'application', 'Application.Abstractions': 'abstractions', Domain: 'domain',
    'Domain.Contracts': 'domain', Infrastructure: 'infrastructure', PersistenceModel: 'persistence', Presentation: 'api', Contracts: 'contracts', ApplicationExtra: 'other' })) {
    assert.deepEqual(contextPathOwnership(`Modules/Identity/${root}/Token.cs`), { module: 'Identity', layer });
  }
  assert.deepEqual(contextPathOwnership('Modules/Identity/tests/FoodDiary.Modules.Identity.Domain.Tests/TokenTests.cs'), { module: 'Identity', layer: 'tests' });
  assert.deepEqual(contextPathOwnership('Modules/Ai/Application/Abstractions/IClient.cs'), { module: 'Ai', layer: 'abstractions' });
  assert.deepEqual(contextPathOwnership('Modules/Ai/Infrastructure/Model/Config.cs'), { module: 'Ai', layer: 'persistence' });
  assert.equal(contextPathOwnership('FoodDiary.Web.Client/src/app/services/domain.service.ts').layer, 'frontend');
});

test('project discovery includes services, shared libraries, hosts and unknown identities after relocation', () => {
  const projects = discoverProjectOwnership([
    'Moved/Shared/FoodDiary.Email.PersistenceModel.csproj',
    'Moved/Provider/FoodDiary.Persistence.PostgreSql.csproj',
    'Moved/Service/FoodDiary.MailRelay.Application.csproj',
    'Moved/Host/FoodDiary.Web.Api.csproj',
    'Moved/Unknown/Future.Component.csproj',
  ]);
  assert.equal(projects.length, 5);
  assert.equal(projectOwnership('Moved/Shared/Email.cs', projects).layer, 'persistence');
  const provider = projectOwnership('Moved/Provider/VerifiedTransactionCommit.cs', projects);
  assert.equal(provider.module, 'FoodDiary.Persistence.PostgreSql');
  assert.equal(provider.layer, 'persistence');
  assert.equal(projectOwnership('Moved/Service/Send.cs', projects).layer, 'application');
  assert.equal(projectOwnership('Moved/Host/Program.cs', projects).layer, 'api');
  assert.equal(projectOwnership('Moved/Unknown/Thing.cs', projects).layer, 'unknown');
});

test('exact file identity preserves paths and test suffixes without substring guesses', () => {
  const path = 'Modules/Identity/tests/RefreshTokenCommandHandlerTests.cs';
  for (const query of [path, path.replaceAll('/', '\\'), 'RefreshTokenCommandHandlerTests.cs', 'RefreshTokenCommandHandlerTests']) {
    assert.equal(exactFileIdentity(path, query), true);
    assert.equal(exactFileIdentity('Modules/Identity/Application/RefreshTokenCommandHandler.cs', query), false);
  }
  assert.equal(exactFileIdentity(path, 'where is RefreshTokenCommandHandlerTests'), false);
});

test('component style siblings need two distinct local subjects and at most one extra word', () => {
  const subjects = new Set(['invite', 'monthly', 'trend', 'card']);
  const named = new Set();
  const matches = (directory, stem) => relatedComponentStyle(
    `FoodDiary.Web.Client/components/${directory}/${stem}.scss`, stem.split('-'), stem.endsWith('-card'), subjects, named);
  assert.equal(matches('invite-monthly-trend-card', 'invite-trend-details'), true);
  assert.equal(matches('invite-monthly-trend-card', 'invite-monthly-trend-card'), true);
  assert.equal(matches('invite-trend-summary', 'invite-trend-summary'), false);
  assert.equal(matches('invite-monthly-trend-card', 'invite-trend-details-editor'), false);
  assert.equal(matches('other-trend-card', 'other-trend-card'), false);
  assert.equal(matches('other-invite-trend-card', 'invite-trend-details'), false);
  assert.equal(matches('invite-monthly-trend-card', 'invite-invite-count'), false);
  assert.equal(matches('invite-only', 'invite-trend-details'), false);
  assert.equal(matches('other-card', 'invite-trend-details'), false);
  subjects.delete('monthly');
  assert.equal(matches('invite-monthly-trend-card', 'invite-monthly-trend-card'), true);
  assert.equal(matches('invite-monthly-trend-card', 'invite-trend-details'), true);
  named.add('FoodDiary.Web.Client/components/invite-monthly-trend-card/invite-monthly-trend-card.ts');
  assert.equal(matches('invite-monthly-trend-card', 'invite-trend-details'), true);
  assert.equal(matches('invite-daily-trend-card', 'invite-trend-details'), false);
});

test('compound read subjects require every qualifier and preserve lookup shape', () => {
  const terms = new Set(['read', 'stock', 'entry']);
  const matches = name => completeReadSubject(`Modules/Stock/Application/Queries/${name}QueryHandler.cs`, terms);
  assert.equal(matches('GetStockEntries'), true);
  assert.equal(matches('GetArchivedStockEntries'), false);
  assert.equal(matches('GetStockEntryById'), false);
  assert.equal(matches('GetStockEntryByOwner'), false);
  assert.equal(matches('GetStock'), false);
  assert.equal(matches('PreviewStockEntry'), false);
  terms.add('detail');
  assert.equal(matches('GetStockEntryById'), true);
  assert.equal(matches('GetStockEntries'), false);
  terms.delete('detail');
  terms.add('archived');
  assert.equal(matches('GetArchivedStockEntries'), true);
});

test('English plural recall preserves previous alternatives and recognizes es plurals', () => {
  for (const [plural, singular] of [['indexes', 'index'], ['boxes', 'box'], ['classes', 'class'], ['watches', 'watch'], ['brushes', 'brush'], ['buzzes', 'buzz']]) {
    assert.equal(englishMorphologicalVariants(plural)[0], singular);
    assert.ok(englishMorphologicalVariants(plural).includes(plural.slice(0, -1)));
  }
  assert.deepEqual(englishMorphologicalVariants('policies'), ['policy']);
  assert.deepEqual(englishMorphologicalVariants('addresses'), ['address', 'addresse']);
  assert.deepEqual(englishMorphologicalVariants('users'), ['user']);
  assert.deepEqual(englishMorphologicalVariants('class'), []);
  assert.deepEqual(englishMorphologicalVariants('индексы'), []);
  assert.ok(englishMorphologicalVariants('running').includes('run'));
  assert.ok(englishMorphologicalVariants('retried').includes('retry'));
  assert.ok(englishMorphologicalVariants('verified').includes('verify'));
});

test('bounded identity recall is independent of body length and uses stable ties', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE context_search(record_type, record_key, path, source_path, category, title, body);
      CREATE VIRTUAL TABLE context_search_identity USING fts5(path, title);
      CREATE TABLE context_search_features(context_rowid, path, layer, module, role, is_test, extension);
    `);
    for (const [id, path] of [[1, 'b/index.md'], [2, 'a/index.md']]) {
      db.prepare('INSERT INTO context_search(rowid, record_type, record_key, path, source_path, category, title, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, 'wiki-page', path, path, path, 'wiki-page', 'Index', 'unrelated detail '.repeat(id * 10000));
      db.prepare('INSERT INTO context_search_identity(rowid, path, title) VALUES (?, ?, ?)').run(id, path, 'Index');
      db.prepare('INSERT INTO context_search_features VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, path, '', '', 'workflow', 0, '.md');
    }
    const before = findIdentityCandidates(db, 'title : "index"*', 1);
    assert.equal(before.length, 1);
    assert.equal(before[0].path, 'a/index.md');
    db.exec("UPDATE context_search SET body = 'short'");
    assert.deepEqual(findIdentityCandidates(db, 'title : "index"*', 1), before);
    assert.deepEqual(findIdentityCandidates(db, 'title : "absent"*', 1), []);
  } finally { db.close(); }
});

test('compound identity recall reserves distinct paths before applying the candidate limit', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE context_search(record_type, record_key, path, source_path, category, title, body);
      CREATE VIRTUAL TABLE context_search_identity USING fts5(path, title);
      CREATE TABLE context_search_features(context_rowid, path, layer, module, role, is_test, extension);`);
    const insert = db.prepare('INSERT INTO context_search VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (let index = 0; index < 21; index++) {
      const path = index < 20 ? 'Area/Noise.cs' : 'Area/GetStarOrchard.cs';
      const title = index < 20 ? 'star orchard' : 'read star orchard details handler';
      const row = insert.run('code', String(index), path, path, 'csharp', title, 'irrelevant');
      db.prepare('INSERT INTO context_search_identity(rowid,path,title) VALUES (?,?,?)').run(row.lastInsertRowid, path, title);
      db.prepare('INSERT INTO context_search_features VALUES (?, ?, ?, ?, ?, ?, ?)').run(row.lastInsertRowid, path, '', '', 'handler', 0, '.cs');
    }
    const result = findIdentityCandidates(db, '"star"* AND "orchard"*', 2, true);
    assert.equal(result.length, 2);
    assert.equal(new Set(result.map(item => item.path)).size, 2);
    assert.ok(result.some(item => item.path === 'Area/GetStarOrchard.cs'));
  } finally { db.close(); }
});

test('batch count falls back to the virtual table when FTS5 column sizes are disabled', () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec("CREATE VIRTUAL TABLE context_search USING fts5(body, columnsize=0); INSERT INTO context_search VALUES ('first'), ('second')");
    assert.equal(searchContextBatch(database, [{}], (db, q, l, f, state) => state.indexedDocuments).results[0], 2);
  } finally { database.close(); }
});

test('batch metadata and rows share one snapshot; next batch sees committed changes', () => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-batch-'));
  const reader = new DatabaseSync(join(root, 'graph.sqlite'));
  const writer = new DatabaseSync(join(root, 'graph.sqlite'));
  try {
    reader.exec('PRAGMA journal_mode=WAL; CREATE VIRTUAL TABLE context_search USING fts5(body); INSERT INTO context_search VALUES (\'first\')');
    let countReads = 0;
    const originalCacheSize = reader.prepare('PRAGMA cache_size').get().cache_size;
    const observed = {
      exec: sql => reader.exec(sql),
      prepare: sql => { if (sql.includes('COUNT(*)')) countReads++; return reader.prepare(sql); },
    };
    const first = searchContextBatch(observed, [{ query: 'a', limit: 10 }, { query: 'b' }], (db, query, limit, filters, state) => {
      assert.equal(reader.prepare('PRAGMA cache_size').get().cache_size, -65536);
      if (query === 'a') writer.exec("INSERT INTO context_search VALUES ('second')");
      return { count: state.indexedDocuments, rows: reader.prepare('SELECT body FROM context_search').all().length, limit };
    });
    assert.deepEqual(first.results, [{ count: 1, rows: 1, limit: 10 }, { count: 1, rows: 1, limit: 20 }]);
    assert.equal(countReads, 1);
    assert.equal(reader.prepare('PRAGMA cache_size').get().cache_size, originalCacheSize);
    assert.equal(searchContextBatch(reader, [{}], (db, q, l, f, state) => state.indexedDocuments).results[0], 2);
    const failure = new Error('original search error');
    assert.throws(() => searchContextBatch(reader, [{}], () => { throw failure; }), error => error === failure);
    assert.equal(reader.prepare('PRAGMA cache_size').get().cache_size, originalCacheSize);
    assert.equal(searchContextBatch(reader, [{}], (db, q, l, f, state) => state.indexedDocuments).results[0], 2);
  } finally {
    writer.close(); reader.close(); rmSync(root, { recursive: true, force: true });
  }
});

test('a one-shot parser signals once when the complete request has reached stdin', async () => {
  const input = 'x'.repeat(256 * 1024);
  let submitted = 0;
  const result = await runGraphProcess(process.execPath,
    ['-e', "process.stdout.write(String(require('node:fs').readFileSync(0).length))"],
    { input, inputSent: () => submitted++ });
  assert.equal(submitted, 1);
  assert.equal(result, String(input.length));
});

test('two parser processes share one byte limit including stderr', async () => {
  const outputBudget = { bytes: 0 };
  const run = () => runGraphProcess(process.execPath, ['-e',
    "process.stdout.write('1234'); process.stderr.write('12');"], { maxBuffer: 11, outputBudget });
  const results = await Promise.allSettled([run(), run()]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
  assert.match(results.find(x => x.status === 'rejected').reason.message, /output exceeded 11/);
  assert.equal(outputBudget.bytes, 12);
});

test('child failures preserve stdout start, stderr and exit status', async () => {
  await assert.rejects(runGraphProcess(process.execPath, ['-e',
    "process.stdout.write('COMPILER_ERROR_START\\n' + 'x'.repeat(20000)); process.stderr.write('STDERR_END'); process.exitCode=7;",
  ]), error => error.message.includes('COMPILER_ERROR_START') && error.message.includes('STDERR_END') && error.message.includes('exit=7'));
  assert.equal(await runGraphProcess(process.execPath, ['-e', "process.stdout.write('ok')"]), 'ok');
  await assert.rejects(runGraphProcess(join(tmpdir(), 'nonexistent-wiki-command'), []), /ENOENT/);
});

test('bounded child runner rejects output overflow, invalid deadlines and pre-cancellation', async () => {
  await assert.rejects(runGraphProcess(process.execPath, ['-e', "process.stdout.write('x'.repeat(4096))"], { maxBuffer: 64 }), /output exceeded 64/);
  await assert.rejects(runGraphProcess(process.execPath, [], { timeout: 0 }), /timeout must/);
  const cancelled = new AbortController(); cancelled.abort(new Error('cancel-before-start'));
  await assert.rejects(runGraphProcess(process.execPath, [], { signal: cancelled.signal }), /cancel-before-start/);
});

test('deadlines stop descendants and tolerate a parent that closes its inherited pipes', { timeout: 45000 }, async () => {
  for (const parentExits of [false, true]) {
    const script = "const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});"
      + "console.log('OWNED_CHILD='+child.pid);" + (parentExits ? 'child.unref();process.exit(0);' : 'setInterval(()=>{},1000);');
    let output, failure;
    try { output = await runGraphProcess(process.execPath, ['-e', script], { timeout: 1000 }); } catch (error) { failure = error; output = error.message; }
    const descendant = Number(/OWNED_CHILD=(\d+)/.exec(output)?.[1]);
    assert.equal(Number.isInteger(descendant), true, 'Fixture did not publish its owned child PID.');
    const stillRunning = () => {
      try {
        process.kill(descendant, 0);
        if (process.platform === 'linux' && /\) [ZXx] /.test(readFileSync(`/proc/${descendant}/stat`, 'utf8'))) return false;
        return true;
      } catch (error) { if (['ESRCH', 'ENOENT'].includes(error.code)) return false; throw error; }
    };
    try {
      if (failure) assert.match(failure.message, /timed out/);
      else {
        // Some platforms close inherited pipe handles on parent exit. That is
        // normal completion, not a deadline: explicitly clean the fixture's PID.
        assert.equal(parentExits, true);
        if (stillRunning()) process.kill(descendant, 'SIGKILL');
      }
      const deadline = Date.now() + 5000;
      while (stillRunning() && Date.now() < deadline) await new Promise(resolveWait => setTimeout(resolveWait, 25));
      assert.equal(stillRunning(), false, 'Owned descendant survived its command deadline.');
    } finally { if (stillRunning()) process.kill(descendant, 'SIGKILL'); }
  }
  const controller = new AbortController();
  const result = runGraphProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 10000, signal: controller.signal });
  const assertion = assert.rejects(result, /cancel-during-run/);
  controller.abort(new Error('cancel-during-run'));
  await assertion;
});

test('snapshot cleanup cannot hide the original search failure', () => {
  const original = new Error('search failed');
  const cleanup = new Error('rollback failed');
  const database = {
    exec: sql => { if (sql === 'ROLLBACK') throw cleanup; },
    prepare: () => ({ get: () => ({ count: 0, cache_size: -2000 }) }),
  };
  assert.throws(() => searchContextBatch(database, [{}], () => { throw original; }),
    error => error === original && error.rollbackError === cleanup);
});

test('batch restores custom cache settings and reports restoration failures without losing search errors', () => {
  const reader = new DatabaseSync(':memory:');
  try {
    reader.exec('CREATE VIRTUAL TABLE context_search USING fts5(body); PRAGMA cache_size=123');
    searchContextBatch(reader, [], () => assert.fail('empty batch must not search'));
    assert.equal(reader.prepare('PRAGMA cache_size').get().cache_size, 123);
    const original = new Error('search failed');
    const restoration = new Error('cache restore failed');
    const database = {
      prepare: sql => reader.prepare(sql),
      exec: sql => { if (sql.includes('cache_size = 123')) throw restoration; reader.exec(sql); },
    };
    assert.throws(() => searchContextBatch(database, [{}], () => { throw original; }),
      error => error === original && error.cacheRestoreError === restoration);
    reader.exec('PRAGMA cache_size=123');
    assert.throws(() => searchContextBatch(database, [], () => {}), error => error === restoration);
  } finally { reader.close(); }
});
