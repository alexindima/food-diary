import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readdirSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';
import { captureIndexSources, refreshStandaloneIndexes, queryStandaloneIndex, queryStandaloneIndexSnapshot, querySecurityEvidence, readStandaloneIndexSource } from './code-graph-index-query.mjs';

test('captured index digests preserve newline normalization, UTF-8 decoding and the captured bytes', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-index-bytes-'));
  const file = resolve(root, '.llm-wiki/generated/frontend-index.json');
  try {
    mkdirSync(resolve(root, '.llm-wiki/generated'), { recursive: true });
    for (const bytes of [Buffer.from('{"name":"Пример"}\n'), Buffer.from('{"name":"Пример"}\r\n'),
      Buffer.from('one\rtwo'), Buffer.from([0xfe, 0x61, 0xc3]), Buffer.alloc(0)]) {
      writeFileSync(file, bytes);
      const source = captureIndexSources(root).byIndex.get('frontend');
      writeFileSync(file, 'changed after capture');
      const expected = bytes.toString('utf8');
      assert.equal(source.contentHash, createHash('sha256').update(expected.replaceAll('\r\n', '\n')).digest('hex'));
      assert.equal(source.text, expected);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('removing and restoring generated JSON invalidates all query and compiled records and fingerprints', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-removed-index-'));
  const generated = resolve(root, '.llm-wiki/generated');
  const database = new DatabaseSync(':memory:');
  try {
    // Exercise the writer without executing the CLI or touching a developer's graph.
    const source = readFileSync(new URL('./code-graph.mjs', import.meta.url), 'utf8');
    const writer = source.slice(source.indexOf('function reconcileCatalogRows('), source.indexOf('\n}', source.indexOf('function refreshCompiledIndexes(')) + 2);
    const hash = text => createHash('sha256').update(text).digest('hex');
    const refresh = new Function('repositoryRoot', 'captureIndexSources', 'refreshStandaloneIndexes',
      'sha256', 'queryDocumentSchemaVersion', 'compiledIndexSchemaVersion',
      writer + '; return (database, inputs = captureIndexSources(repositoryRoot)) => [refreshQueryLayer(database, inputs), refreshCompiledIndexes(database, inputs).refreshed];')(
      root, captureIndexSources, refreshStandaloneIndexes, hash, 'test', 'test');
    database.exec(`
      CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE query_documents(category TEXT NOT NULL,record_key TEXT NOT NULL,path TEXT NOT NULL,
        source_path TEXT NOT NULL,record_kind TEXT NOT NULL,source_ordinal INTEGER NOT NULL,payload_json TEXT NOT NULL,
        search_key TEXT, PRIMARY KEY(category,record_key,path)) WITHOUT ROWID;
      CREATE INDEX fixture_paths ON query_documents(category,path COLLATE NOCASE);
      CREATE UNIQUE INDEX fixture_search ON query_documents(search_key) WHERE search_key IS NOT NULL;
      CREATE TABLE compiled_indexes(index_name TEXT PRIMARY KEY,source_path,content_hash,payload_json);
      CREATE TABLE compiled_index_records(index_name,record_kind,record_key,path,source_ordinal,search_text,payload_json);
    `);
    mkdirSync(generated, { recursive: true });
    const populate = () => {
      writeFileSync(resolve(generated, 'frontend-contract-index.json'), '{"components":[{"class":"Card","path":"card.ts"}]}');
      writeFileSync(resolve(generated, 'frontend-index.json'), '{"symbols":[{"name":"Card","path":"card.ts"}]}');
      assert.deepEqual(refresh(database), [1, 1]);
      assert.equal(database.prepare('SELECT COUNT(*) n FROM query_documents').get().n, 1);
      assert.equal(database.prepare('SELECT COUNT(*) n FROM compiled_index_records').get().n, 1);
    };
    populate();
    // A changed header must publish its new hash without rewriting identical
    // rows. A subsequent edit must still update the payload of a retained key.
    const frontend = resolve(generated, 'frontend-index.json');
    const components = resolve(generated, 'frontend-contract-index.json');
    database.exec(`
      CREATE TRIGGER unchanged_symbol BEFORE DELETE ON compiled_index_records BEGIN SELECT RAISE(ABORT,'symbol rewritten'); END;
      CREATE TRIGGER unchanged_component BEFORE DELETE ON query_documents BEGIN SELECT RAISE(ABORT,'component rewritten'); END;
    `);
    for (const path of [frontend, components]) writeFileSync(path, readFileSync(path, 'utf8') + '\n');
    assert.deepEqual(refresh(database), [1, 1]);
    database.exec('DROP TRIGGER unchanged_symbol; DROP TRIGGER unchanged_component');
    for (const path of [frontend, components]) {
      writeFileSync(path, readFileSync(path, 'utf8').replace('"path"', '"role":"changed","path"'));
    }
    assert.deepEqual(refresh(database), [1, 1]);
    for (const table of ['query_documents', 'compiled_index_records']) {
      assert.deepEqual(database.prepare(`SELECT json_extract(payload_json,'$.role') role FROM ${table}`).all().map(row => row.role), ['changed']);
    }
    const captured = captureIndexSources(root);
    rmSync(resolve(generated, 'frontend-contract-index.json'));
    rmSync(resolve(generated, 'frontend-index.json'));
    assert.deepEqual(refresh(database, captured), [0, 0]);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM standalone_indexes').get().n, 2);
    assert.deepEqual(refresh(database), [1, 1]);
    assert.deepEqual(refresh(database), [0, 0]);
    for (const table of ['query_documents', 'compiled_indexes', 'compiled_index_records', 'standalone_indexes']) {
      assert.equal(database.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, 0, table);
    }
    assert.equal(database.prepare("SELECT COUNT(*) n FROM metadata WHERE key LIKE 'query_source:%'").get().n, 0);
    const contracts = resolve(generated, 'backend-contract-index.json');
    writeFileSync(contracts, JSON.stringify({ consumerEdges: [
      { contract: 'Lookup', consumerPath: 'Handler.cs', definitionPaths: ['A.cs', 'B.cs'], isTest: false },
      { contract: 'Item', consumerPath: 'ItemTests.cs', definitionPaths: ['Item.cs'], isTest: true },
      { contract: 'Item', consumerPath: 'FixtureTests.cs', definitionPaths: ['Item.cs'], isTest: true },
    ], textOnlyTestMentions: [
      { contract: 'Item', consumerPath: 'FixtureTests.cs' },
    ], handlerTestEdges: [
      { contract: 'WorkHandler', consumerPath: 'WorkTests.cs', definitionPaths: ['WorkHandler.cs'], isTest: true },
    ] }));
    refresh(database);
    refresh(database);
    assert.equal(database.prepare("SELECT COUNT(*) n FROM query_documents WHERE category='contracts'").get().n, 3);
    database.exec('DROP TABLE module_contract_edges');
    refresh(database);
    assert.deepEqual(database.prepare('SELECT symbol, declaration, consumer, is_test, definition_count FROM module_contract_edges ORDER BY declaration')
      .all().map(row => Object.values(row)), [
        ['Lookup', 'A.cs', 'Handler.cs', 0, 2], ['Lookup', 'B.cs', 'Handler.cs', 0, 2], ['Item', 'Item.cs', 'ItemTests.cs', 1, 1],
        ['WorkHandler', 'WorkHandler.cs', 'WorkTests.cs', 1, 1],
      ]);
    // Contract edges are a multiset. Keep identical edges, remove only the
    // surplus copy and restore an undefined declaration as SQL NULL.
    const edge = { contract: 'Item', consumerPath: 'Duplicate.cs' };
    const count = () => database.prepare("SELECT COUNT(*) n FROM module_contract_edges WHERE declaration IS NULL").get().n;
    writeFileSync(contracts, JSON.stringify({ consumerEdges: [edge, edge] }));
    refresh(database);
    assert.equal(count(), 2);
    database.exec("CREATE TRIGGER unchanged_edge BEFORE INSERT ON module_contract_edges BEGIN SELECT RAISE(ABORT,'edge rewritten'); END");
    writeFileSync(contracts, JSON.stringify({ consumerEdges: [edge] }));
    refresh(database);
    assert.equal(count(), 1);
    database.exec('DROP TRIGGER unchanged_edge');
    const stable = { contract: 'Item', consumerPath: 'Stable.cs' };
    const replaceEdges = consumerEdges => {
      writeFileSync(contracts, JSON.stringify({ consumerEdges }));
      refresh(database);
      assert.deepEqual(database.prepare('SELECT record_key,source_ordinal,payload_json FROM query_documents ORDER BY source_ordinal')
        .all().map(row => Object.values(row)), consumerEdges.map((item, i) =>
          [`consumer:${item.contract}:${item.consumerPath}:${i}`, i, JSON.stringify(item)]));
    };
    replaceEdges([edge, edge, stable]);
    database.exec(`CREATE TABLE fixture_churn(event);
      CREATE TRIGGER shifted_remove AFTER DELETE ON query_documents WHEN OLD.path='Stable.cs'
        BEGIN INSERT INTO fixture_churn VALUES('delete'); END;
      CREATE TRIGGER shifted_insert AFTER INSERT ON query_documents WHEN NEW.path='Stable.cs'
        BEGIN INSERT INTO fixture_churn VALUES('insert'); END`);
    replaceEdges([{ ...edge, contract: 'First' }, edge, edge, stable]);
    replaceEdges([edge, stable, edge]);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM fixture_churn').get().n, 0,
      'A shifted document with an unchanged search identity was deleted or inserted');
    replaceEdges([{ ...stable, isTest: true }, edge, edge]);
    rmSync(contracts);
    refresh(database);
    assert.equal(database.prepare('SELECT COUNT(*) n FROM module_contract_edges').get().n, 0);
    populate();
  } finally {
    database.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('standalone SQLite indexes preserve counts, order, nested sections and literal Unicode queries', () => {
  const parent = resolve(import.meta.dirname, '../../.artifacts/llm-wiki/index-query-fixtures');
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, 'contract-'));
  const generated = resolve(root, '.llm-wiki/generated');
  mkdirSync(resolve(generated, 'modules'), { recursive: true });
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);');
  const write = (name, document) => writeFileSync(resolve(generated, name), JSON.stringify(document));
  try {
    write('repository-catalog.json', { summary: { projects: 3 }, dotnet: { projects: [{ name: 'Beta' }, { name: 'Alpha' }, { name: 'Gamma' }] }, empty: [] });
    write('csharp-symbol-index.json', { symbols: [{ name: 'First', path: 'Папка с пробелом/Тип.cs' }, { name: 'literal_value' }, { name: 'Last' }] });
    write('configuration-index.json', { optionTypes: [{ name: 'MailOptions' }], configurationFiles: [{ path: 'appsettings.json', keys: ['Mail:Host','Storage:Path'] }], environmentFiles: [{ path: '.env.example', variables: ['MAIL_HOST'] }] });
    for (const file of ['frontend-index.json','frontend-contract-index.json','backend-contract-index.json','architecture-health-index.json','domain-data-index.json','quality-index.json','runtime-topology.json','sensitive-data-index.json']) {
      write(file, { entries: [{ name: 'First' }, { name: 'Second' }] });
    }
    const entries = [{ name: 'First' }, { name: 'Second' }];
    write('quality-index.json', { entries, criticalSymbols: [
      { name: 'RefreshToken', path: 'Modules/Identity/Token.cs', role: 'handler', testReferenceCount: 3 },
      { name: 'AuthorizeAccess', path: 'Modules/Identity/Access.cs', role: 'handler', testReferenceCount: 0 },
      { name: 'TokenHelper', path: '.llm-wiki/tools/token.ps1', testReferenceCount: 0 },
      { name: 'Ordinary', path: 'Modules/Other.cs', role: 'other', testReferenceCount: 0 },
    ] });
    write('runtime-topology.json', { entries, webhooks: [{ name: 'Hook' }], networkPolicies: [], composeServices: [
      { name: 'internal', ports: [], environmentKeys: [], networks: [] },
      { name: 'exposed', ports: ['80'], environmentKeys: [], networks: [] },
    ] });
    write('sensitive-data-index.json', { entries, summary: { health: 2 }, externalTransfers: [{ path: 'Provider.cs' }], potentialLogging: [] });
    writeFileSync(resolve(generated, 'modules/zeta.md'), 'zeta');
    writeFileSync(resolve(generated, 'modules/user.md'), 'user');
    assert.equal(queryStandaloneIndex(database, root, { index: 'symbols' }).unavailableReason, 'standalone-index-projection-missing');
    assert.equal(refreshStandaloneIndexes(database, root), 12);
    assert.equal(refreshStandaloneIndexes(database, root), 0);
    database.prepare("UPDATE metadata SET value='old' WHERE key='standalone_index_schema_version'").run();
    assert.equal(queryStandaloneIndex(database, root, { index: 'symbols' }).unavailableReason, 'standalone-index-schema-stale');
    assert.equal(refreshStandaloneIndexes(database, root), 12);
    const catalog = queryStandaloneIndex(database, root, { index: 'catalog', limit: 2 }).index;
    assert.deepEqual(catalog.summary, { projects: 3 });
    assert.deepEqual(catalog.sections, [
      { name: 'dotnet.projects', count: 3, items: [{ name: 'Beta' }, { name: 'Alpha' }] },
      { name: 'empty', count: 0, items: [] },
    ]);
    assert.equal(catalog.compiledIndex.source, 'sqlite-standalone-index');
    const unicode = queryStandaloneIndex(database, root, { index: 'symbols', query: 'Папка Тип', limit: 2 }).index.sections[0];
    assert.equal(unicode.count, 1);
    assert.equal(unicode.items[0].path, 'Папка с пробелом/Тип.cs');
    assert.deepEqual(queryStandaloneIndex(database, root, { index: 'symbols', query: 'literal_value' }).index.sections[0].items, [{ name: 'literal_value' }]);
    assert.equal(queryStandaloneIndex(database, root, { index: 'symbols', query: "missing ' OR 1=1 --" }).index.sections[0].count, 0);
    const configuration = queryStandaloneIndex(database, root, { index: 'configuration', query: 'Mail' }).index;
    assert.deepEqual(configuration.sections.map(section => [section.name, section.count]), [['optionTypes',1],['configurationKeys',1],['environmentVariables',1]]);
    assert.deepEqual(configuration.sections[1].items, [{ path: 'appsettings.json', key: 'Mail:Host' }]);
    const modules = queryStandaloneIndex(database, root, { index: 'modules', query: 'user', limit: 1 }).index;
    assert.equal(modules.count, 1);
    assert.deepEqual(modules.items, ['.llm-wiki/generated/modules/user.md']);
    for (const index of ['frontend','frontend-contract','backend-contract','architecture-health','domain-data','quality','runtime','sensitive-data']) {
      const result = queryStandaloneIndex(database, root, { index, limit: 1 });
      assert.equal(result.ready, true);
      assert.deepEqual(result.index.sections.find(section => section.name === 'entries'), { name: 'entries', count: 2, items: [{ name: 'First' }] });
    }
    const security = querySecurityEvidence(database, root, 1);
    assert.equal(security.ready, true);
    assert.deepEqual(security.securityTestSignals.map(item => item.name), ['AuthorizeAccess']);
    assert.deepEqual(security.runtime.composeServices.map(item => item.name), ['exposed']);
    assert.deepEqual(security.sensitive.summary, { health: 2 });
    assert.throws(() => querySecurityEvidence(database, root, 0), /between 1 and 50/);
    write('csharp-symbol-index.json', { symbols: [{ name: 'Updated' }] });
    assert.equal(queryStandaloneIndex(database, root, { index: 'symbols' }).unavailableReason, 'standalone-index-projection-stale');
    assert.equal(refreshStandaloneIndexes(database, root), 1);
    assert.deepEqual(queryStandaloneIndex(database, root, { index: 'symbols' }).index.sections[0].items, [{ name: 'Updated' }]);
    rmSync(resolve(generated, 'csharp-symbol-index.json'));
    assert.equal(queryStandaloneIndex(database, root, { index: 'symbols' }).unavailableReason, 'compiled-source-missing');
    refreshStandaloneIndexes(database, root);
    assert.equal(database.prepare("SELECT COUNT(*) count FROM standalone_index_records WHERE index_name='symbols'").get().count, 0);
    assert.throws(() => queryStandaloneIndex(database, root, { index: 'catalog', limit: 0 }), /between 1 and 50/);
  } finally {
    database.close();
    assert.ok(resolve(root).startsWith(parent + sep));
    rmSync(root, { recursive: true, force: true });
  }
});

test('standalone refresh retains unchanged records and handles edits, reorder, empty and removed sections', () => {
  const parent = resolve(import.meta.dirname, '../../.artifacts/llm-wiki/index-query-fixtures');
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(resolve(parent, 'delta-'));
  const generated = resolve(root, '.llm-wiki/generated');
  mkdirSync(generated, { recursive: true });
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const write = document => writeFileSync(resolve(generated, 'quality-index.json'), JSON.stringify(document));
  const records = [{name:'Alpha'},{name:'Beta'},{name:'Gamma'}];
  try {
    write({summary:{version:1},entries:records,obsolete:[{name:'Removed'}]});
    assert.equal(refreshStandaloneIndexes(db,root),1);
    db.exec(`CREATE TABLE writes(kind TEXT);
      CREATE TRIGGER record_insert AFTER INSERT ON standalone_index_records BEGIN INSERT INTO writes VALUES('insert'); END;
      CREATE TRIGGER record_update AFTER UPDATE ON standalone_index_records BEGIN INSERT INTO writes VALUES('update'); END;
      CREATE TRIGGER record_delete AFTER DELETE ON standalone_index_records BEGIN INSERT INTO writes VALUES('delete'); END;`);
    write({summary:{version:2},entries:records,obsolete:[{name:'Removed'}]});
    assert.equal(refreshStandaloneIndexes(db,root),1);
    assert.equal(db.prepare('SELECT COUNT(*) count FROM writes').get().count,0);
    write({summary:{version:2},entries:[records[0],{name:'Edited'},records[2]],obsolete:[{name:'Removed'}]});
    assert.equal(refreshStandaloneIndexes(db,root),1);
    assert.deepEqual(db.prepare('SELECT kind FROM writes').all(),[{kind:'update'}].map(value=>Object.assign(Object.create(null),value)));
    db.exec('DELETE FROM writes');
    write({empty:[],entries:[records[2],records[0]]});
    assert.equal(refreshStandaloneIndexes(db,root),1);
    assert.deepEqual(queryStandaloneIndex(db,root,{index:'quality'}).index.sections,[{name:'empty',count:0,items:[]},{name:'entries',count:2,items:[records[2],records[0]]}]);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM writes WHERE kind='delete'").get().count,2);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM writes WHERE kind='update'").get().count,2);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM writes WHERE kind='insert'").get().count,0);
    db.exec('DELETE FROM writes');
    write({empty:[],entries:[]});
    assert.equal(refreshStandaloneIndexes(db,root),1);
    assert.equal(db.prepare('SELECT COUNT(*) count FROM standalone_index_records').get().count,0);
    assert.equal(db.prepare("SELECT COUNT(*) count FROM writes WHERE kind='delete'").get().count,2);
    assert.deepEqual(queryStandaloneIndexSnapshot(db,root,{index:'quality'}),queryStandaloneIndex(db,root,{index:'quality'}));
    // The wrapper must end its read transaction even when source validation fails.
    write({empty:[],entries:[{name:'Stale'}]});
    assert.equal(queryStandaloneIndexSnapshot(db,root,{index:'quality'}).unavailableReason,'standalone-index-projection-stale');
    assert.equal(refreshStandaloneIndexes(db,root),1);
    assert.throws(()=>queryStandaloneIndexSnapshot(db,root,{index:'quality',limit:0}),/between 1 and 50/);
    db.exec('BEGIN; ROLLBACK');
    const capturedSource=readStandaloneIndexSource(root,'quality');
    let changedDuringQuery = false;
    db.function('instr', (text, term) => {
      if (!changedDuringQuery) { changedDuringQuery = true; write({entries:[{name:'Concurrent edit'}]}); }
      return String(text).indexOf(term) + 1;
    });
    assert.equal(queryStandaloneIndexSnapshot(db,root,{index:'quality',query:'Stale'},capturedSource).unavailableReason,'standalone-index-source-changed');
    db.exec('BEGIN; ROLLBACK');
    // Reusing a previously captured source must still reject a change that
    // happened before projection, even if its old SQL rows are consistent.
    refreshStandaloneIndexes(db,root,['quality'],new Map([['quality',capturedSource]]));
    assert.equal(queryStandaloneIndexSnapshot(db,root,{index:'quality'},capturedSource).unavailableReason,'standalone-index-source-changed');
    refreshStandaloneIndexes(db,root);
    db.prepare('INSERT INTO standalone_index_records VALUES (?,?,?,?,?)').run('quality','entries',-1,'invalid','{}');
    db.prepare('INSERT INTO standalone_index_records VALUES (?,?,?,?,?)').run('quality','entries',0.5,'invalid','{}');
    write({summary:{changed:true},entries:[{name:'Concurrent edit'}]});
    refreshStandaloneIndexes(db,root);
    assert.equal(queryStandaloneIndex(db,root,{index:'quality'}).index.sections[0].count,1);
    const beforeInvalid=db.prepare('SELECT * FROM standalone_index_records').all();
    write({'a.b':[],a:{b:[]}});
    db.exec('BEGIN');
    assert.throws(()=>refreshStandaloneIndexes(db,root),/Duplicate standalone index section/);
    db.exec('ROLLBACK');
    assert.deepEqual(db.prepare('SELECT * FROM standalone_index_records').all(),beforeInvalid);
  } finally {
    db.close();
    assert.ok(resolve(root).startsWith(parent + sep));
    rmSync(root,{recursive:true,force:true});
  }
});

test('inserting and removing entries in a large catalog preserves ordered rows without rewriting the suffix', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    const records = Array.from({ length: 1000 }, (_, i) => ({ name: 'Consumer' + i }));
    const refresh = entries => {
      const text = JSON.stringify({ entries });
      const source = { text, contentHash: createHash('sha256').update(text).digest('hex'), sourcePath: 'fixture.json' };
      const previous = db.prepare('SELECT total_changes() n').get().n;
      refreshStandaloneIndexes(db, '.', ['backend-contract'], new Map([['backend-contract', source]]));
      const rows = db.prepare('SELECT ordinal, search_text, payload_json FROM standalone_index_records ORDER BY ordinal').all();
      assert.equal(rows.length, entries.length);
      for (const [i, row] of rows.entries()) {
        assert.ok(Number.isSafeInteger(row.ordinal) && row.ordinal >= 0);
        const payload = JSON.stringify(entries[i]);
        assert.equal(row.payload_json, payload);
        assert.equal(row.search_text, payload.toLowerCase());
      }
      return db.prepare('SELECT total_changes() n').get().n - previous;
    };
    refresh(records);
    const changed = [{ name: 'First' }, ...records.slice(0, 300), { name: 'Middle' }, ...records.slice(300)];
    assert.ok(refresh(changed) <= 6, 'two inserts rewrote existing catalog entries');
    assert.ok(refresh(records) <= 6, 'two removals rewrote existing catalog entries');
    // Duplicate values and moved rows must still come back in source order.
    refresh([records[505], records[505], ...records.toReversed(), records[0]]);
    // Simulate a legacy dense section with a damaged row before migration.
    db.exec('DELETE FROM standalone_index_records');
    const insert = db.prepare("INSERT INTO standalone_index_records VALUES ('backend-contract','entries',?,?,?)");
    for (const [i, value] of records.entries()) insert.run(i, JSON.stringify(value).toLowerCase(), JSON.stringify(value));
    insert.run(0.5, 'invalid', '{}');
    refresh(changed);
    assert.ok(refresh(records) <= 6);
    // Repeated edits can exhaust the space between two anchors.
    for (let i = 0; i < 20; i++) {
      records.splice(1, 0, { name: 'New' + i });
      refresh(records);
    }
    refresh(records.slice(0, 2));
    refresh([]);
  } finally { db.close(); }
});

function copyGraphTools(root) {
  const tools = resolve(root, '.llm-wiki/tools');
  for (const directory of [tools, resolve(root, '.llm-wiki/generated'), resolve(root, '.llm-wiki/policies')]) {
    mkdirSync(directory, { recursive: true });
  }
  for (const file of readdirSync(import.meta.dirname)) {
    if (/^(?:code-graph.*|wiki-markdown-links)\.mjs$/.test(file) && !file.endsWith('.test.mjs')) {
      copyFileSync(resolve(import.meta.dirname, file), resolve(tools, file));
    }
  }
  copyFileSync(resolve(import.meta.dirname, '../policies/context-search-ranking.json'),
    resolve(root, '.llm-wiki/policies/context-search-ranking.json'));
}

test('a cold or stale test plan uses only verified indexes and leaves the shared graph unpublished', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-plan-projection-'));
  const generated = resolve(root, '.llm-wiki/generated');
  const dbPath = resolve(root, 'graph.sqlite');
  try {
    copyGraphTools(root);
    const cli = resolve(root, '.llm-wiki/tools/code-graph.mjs');
    const plan = (...args) => JSON.parse(execFileSync(process.execPath, [cli, 'compiled-context',
      '--database=graph.sqlite', '--compiled-mode=test-plan', '--path=card.html', ...args], { cwd: root, timeout: 30000, encoding: 'utf8' }));
    const recover = ['--prepare-test-plan', '--include-test-plan-contracts'];
    const projects = [{ name: 'Card.Tests', isTestProject: true, path: 'Tests/Card.Tests.csproj' }];
    const indexes = { 'repository-catalog': { dotnet: { projects } }, 'csharp-symbol-index': {}, 'frontend-index': {} };
    for (const [name, value] of Object.entries(indexes)) writeFileSync(resolve(generated, name + '.json'), JSON.stringify(value));
    assert.equal(plan(...recover).unavailableReason, 'task-brief-impact-frontend-contracts-projection-missing');
    const save = consumerPath => writeFileSync(resolve(generated, 'frontend-contract-index.json'), JSON.stringify({
      components: [{ class: 'Card', templatePath: 'card.html', path: 'card.ts' }],
      consumerEdges: [{ component: 'Card', consumerPath }, { component: 'Unrelated', consumerPath: 'other.html' }],
    }));
    save('first.html');
    const cold = plan(...recover);
    assert.equal(cold.ready, true);
    assert.deepEqual(cold.catalog.dotnet.projects, projects);
    assert.deepEqual(cold.frontendContracts.consumerEdges, [{ component: 'Card', consumerPath: 'first.html' }]);
    assert.equal(existsSync(dbPath), false);
    assert.equal(plan().ready, false);
    const db = new DatabaseSync(dbPath);
    try {
      for (const [index, name] of [['repository-catalog', 'catalog'], ['csharp-symbols', 'symbols'], ['frontend', 'frontend']]) {
        const source = readStandaloneIndexSource(root, name);
        db.prepare('INSERT INTO compiled_indexes(index_name, source_path, content_hash, payload_json) VALUES (?, ?, ?, ?)')
          .run(index, source.sourcePath, 'stale', source.text);
      }
    } finally { db.close(); }
    save('second.html');
    const current = plan(...recover);
    assert.notEqual(current.sourceHashes.frontendContract, cold.sourceHashes.frontendContract);
    assert.deepEqual(current.frontendContracts.consumerEdges, [{ component: 'Card', consumerPath: 'second.html' }]);
    assert.equal(plan().unavailableReason, 'compiled-index-projection-stale');
    assert.equal(existsSync(dbPath + '.fingerprint'), false);
  } finally {
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep));
    rmSync(root, { recursive: true, force: true });
  }
});

test('catalogue insertions reuse FTS rows and expose current keys for duplicate, numeric and same-line records', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-catalogue-'));
  const tools = resolve(root, '.llm-wiki/tools');
  const generated = resolve(root, '.llm-wiki/generated');
  const contracts = resolve(generated, 'backend-contract-index.json');
  const dbPath = resolve(root, 'graph.sqlite');
  try {
    copyGraphTools(root);
    // Run the real CLI against just these catalogues, without requiring Git state or a developer's graph.
    const script = `
      import childProcess from 'node:child_process';
      import { existsSync } from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      childProcess.execFileSync = (command, args) => {
        if (command === 'git' && args.includes('rev-parse')) return 'a'.repeat(40);
        if (command === 'git' && args.includes('ls-files')) {
          const project = 'Area/FoodDiary.Modules.Catalog.Domain.csproj';
          return 'AGENTS.md\\0' + (existsSync(project) ? project + '\\0' : '');
        }
        if (command === 'git' && args.includes('status')) return '';
        throw new Error('Unexpected fixture subprocess: ' + command);
      };
      childProcess.execFile = (command, args, options, done) => done(null, childProcess.execFileSync(command, args));
      syncBuiltinESMExports();
      await import('./.llm-wiki/tools/code-graph.mjs');
    `;
    const run = (action, ...args) => JSON.parse(execFileSync(process.execPath,
      ['--input-type=module', '-e', script, 'code-graph.mjs', action, '--database=graph.sqlite', ...args],
      { cwd: root, encoding: 'utf8', timeout: 30000 }));
    const edge = { contract: 'Орбита', consumerPath: 'Area/Card.cs' };
    const document = { contracts: [{ id: 'numeric:0', path: 'Area/Id.cs' }], consumerEdges: [edge, edge] };
    const save = () => writeFileSync(contracts, JSON.stringify(document));
    save();
    writeFileSync(resolve(generated, 'frontend-contract-index.json'), JSON.stringify({
      apiCalls: ['/start-link', '/start', '/begin-link', '/begin'].map((urlExpression, i) =>
        ({ path: 'Auth.ts', method: 'POST', line: i < 2 ? 0 : 43, urlExpression })),
    }));
    assert.equal(run('build').contextSearch.writtenRecords, 7);
    // This fixture owns its default graph. A hosted incremental refresh gets
    // a larger cache, while initial builds and explicit limits remain bounded.
    const profiledBuild = (name, ...args) => {
      const directory = resolve(root, name);
      execFileSync(process.execPath,
        ['--input-type=module', '-e', script, 'code-graph.mjs', 'build', '--reuse-current=true', ...args],
        { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env,
          FOODDIARY_MCP_IDLE_CHECKPOINT: '1', LLM_WIKI_GRAPH_PROFILE_DIRECTORY: directory } });
      const [file] = readdirSync(directory);
      const profile = JSON.parse(readFileSync(resolve(directory, file), 'utf8'));
      for (const phase of ['databaseOpen', 'publicationMetadata', 'transactionCommit', 'buildSummary', 'fingerprintPublication', 'databaseClose']) {
        assert.ok(profile.phasesMs[phase] >= 0, phase);
      }
      assert.ok(Number.isSafeInteger(profile.writer.sourceRowsChanged) && profile.writer.sourceRowsChanged >= 0);
      assert.ok(profile.writer.walFileBytesBefore >= 0);
      assert.ok(profile.writer.walFileBytesAfter > 0);
      // A missing publication prevents the next waiter from reusing this build.
      rmSync(resolve(root, '.artifacts/llm-wiki/code-graph/code-graph.fingerprint'));
      return profile.writer;
    };
    const initialWriter = profiledBuild('initial');
    assert.equal(initialWriter.idleCheckpoint, false);
    assert.equal(initialWriter.writeCacheKiB, 65536);
    const hosted = profiledBuild('hosted');
    assert.equal(hosted.idleCheckpoint, true);
    assert.equal(hosted.writeCacheKiB, 196608);
    assert.equal(profiledBuild('limited', '--write-cache-kib=4096').writeCacheKiB, 4096);
    const read = () => {
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const plan = db.prepare('EXPLAIN QUERY PLAN SELECT record_key FROM query_documents WHERE search_key=?').all('key');
        assert.match(plan[0].detail, /ix_query_documents_search_key/);
        return db.prepare(`SELECT q.record_key, q.search_key, s.rowid, s.title, s.body, i.title identity_title
          FROM query_documents q JOIN context_search s ON s.record_key=coalesce(q.search_key,q.record_key)
          JOIN context_search_identity i ON s.rowid=i.rowid ORDER BY q.category, q.source_ordinal`).all();
      } finally { db.close(); }
    };
    const initial = read();
    assert.equal(initial.length, 7);
    // The fixture inventory excludes tooling. A ranking edit invalidates the
    // publication without rewriting every search document. A renderer edit must
    // invalidate the physical rows even with identical input documents.
    const publication = run('build');
    writeFileSync(resolve(tools, 'code-graph.mjs'), '\n// ranking revision\n', { flag: 'a' });
    const rankingEdit = run('build');
    assert.notEqual(rankingEdit.graphDependencyFingerprint, publication.graphDependencyFingerprint);
    assert.equal(rankingEdit.contextSearch.refreshed, false);
    assert.equal(rankingEdit.contextSearch.fingerprint, publication.contextSearch.fingerprint);
    writeFileSync(resolve(tools, 'code-graph-context-projection.mjs'), '\n// renderer revision\n', { flag: 'a' });
    const rendererEdit = run('build');
    assert.equal(rendererEdit.contextSearch.mode, 'full');
    assert.equal(rendererEdit.contextSearch.writtenRecords, initial.length);
    assert.deepEqual(read(), initial);
    assert.equal(initial[0].search_key, null);
    assert.equal(initial[0].title, 'numeric:0');
    assert.notEqual(initial[1].search_key, initial[2].search_key);
    assert.deepEqual(initial.slice(3).map(row => row.record_key),
      ['api-call:Auth.ts:POST:0', 'api-call:Auth.ts:POST:0:2', 'api-call:Auth.ts:POST:43', 'api-call:Auth.ts:POST:43:2']);
    assert.ok(initial.slice(3).every(row => row.search_key === null));
    document.consumerEdges.unshift({ contract: 'Added', consumerPath: 'Area/New.cs' });
    save();
    const changed = run('build').contextSearch;
    assert.equal(changed.writtenRecords, 1);
    assert.equal(changed.deletedRecords, 0);
    const shifted = read();
    for (const i of [1, 2]) {
      assert.deepEqual({ ...shifted[i + 1] }, { ...initial[i], record_key: `consumer:Орбита:Area/Card.cs:${i + 1}` });
      assert.equal(shifted[i + 1].identity_title, shifted[i + 1].title);
    }
    const lookup = run('query', '--category=contracts', '--query=Card.cs:3').records;
    assert.deepEqual(lookup.map(row => row.recordKey), ['consumer:Орбита:Area/Card.cs:3']);
    const search = () => run('search', '--query=Орбита').records;
    const results = search();
    assert.equal(results[0].recordKey, 'consumer:Орбита:Area/Card.cs:2');
    assert.ok(results[0].title.startsWith(results[0].recordKey));
    assert.equal(run('build').contextSearch.refreshed, false);
    run('build', '--database=clean.sqlite');
    assert.deepEqual(run('search', '--query=Орбита', '--database=clean.sqlite').records, results);
    document.consumerEdges.shift();
    save();
    const removed = run('build').contextSearch;
    assert.equal(removed.deletedRecords, 1);
    assert.equal(removed.writtenRecords, 0);
    assert.deepEqual(read(), initial);
    assert.equal(search()[0].recordKey, 'consumer:Орбита:Area/Card.cs:1');

    const project = resolve(root, 'Area/FoodDiary.Modules.Catalog.Domain.csproj');
    const owners = () => {
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        return db.prepare("SELECT module, layer FROM context_search_features WHERE path='Area/Card.cs'")
          .all().map(row => [row.module, row.layer]);
      } finally { db.close(); }
    };
    const fallback = owners();
    mkdirSync(resolve(root, 'Area'));
    writeFileSync(project, '<Project />');
    const addedProject = run('build').contextSearch;
    assert.equal(addedProject.mode, 'incremental');
    assert.equal(addedProject.writtenRecords, 4); // project, contract and two consumers
    assert.deepEqual(owners(), [['Catalog', 'domain'], ['Catalog', 'domain']]);
    rmSync(project);
    assert.equal(run('build').contextSearch.mode, 'incremental');
    assert.deepEqual(owners(), fallback);

    const guide = resolve(root, 'AGENTS.md');
    writeFileSync(guide, '# Первая');
    assert.equal(run('build').contextSearch.writtenRecords, 1);
    const stamp = statSync(guide);
    writeFileSync(guide, '# Вторая');
    utimesSync(guide, stamp.atime, stamp.mtime);
    const edited = run('build').contextSearch;
    assert.equal(edited.writtenRecords, 1);
    assert.equal(run('build', '--reuse-current').reusedCurrent, true);
    const reuse = run('build', '--reuse-current', '--skip-typescript=true', '--timings');
    assert.equal(reuse.reusedCurrent, true);
    assert.ok(reuse.phasesMs.lockWait >= 0 && reuse.phasesMs.sourceSnapshot >= 0);
    assert.equal(reuse.phasesMs.sourceInventory, undefined);
    assert.equal(run('build', '--reuse-current').phasesMs, undefined);
    const damaged = new DatabaseSync(dbPath);
    try {
      assert.equal(damaged.prepare("SELECT title FROM context_search WHERE path='AGENTS.md'").get().title, 'Вторая');
      for (const [table, id] of [['context_search','rowid'], ['context_search_identity','rowid'], ['context_search_features','context_rowid']]) {
        damaged.prepare(`DELETE FROM ${table} WHERE ${id}=?`).run(edited.documents);
      }
    } finally { damaged.close(); }
    const restored = run('build', '--reuse-current');
    assert.equal(restored.contextSearch.mode, 'full');
    assert.equal(restored.contextSearch.documents, edited.documents);
    assert.equal(restored.contextSearch.fingerprint, edited.fingerprint);
    // No catalog changed during repair. Deferred payloads must still reach FTS.
    assert.deepEqual(read(), initial);
    assert.equal(run('build', '--reuse-current').reusedCurrent, true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
