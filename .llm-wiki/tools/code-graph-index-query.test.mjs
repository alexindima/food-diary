import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';
import { refreshStandaloneIndexes, queryStandaloneIndex, queryStandaloneIndexSnapshot, querySecurityEvidence, readStandaloneIndexSource } from './code-graph-index-query.mjs';

test('removing and restoring generated JSON invalidates all query and compiled records and fingerprints', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-removed-index-'));
  const generated = resolve(root, '.llm-wiki/generated');
  const database = new DatabaseSync(':memory:');
  try {
    // Exercise the writer without executing the CLI or touching a developer's graph.
    const source = readFileSync(new URL('./code-graph.mjs', import.meta.url), 'utf8');
    const writer = source.slice(source.indexOf('function refreshQueryLayer('), source.indexOf('\n}', source.indexOf('function refreshCompiledIndexes(')) + 2);
    const hash = text => createHash('sha256').update(text).digest('hex');
    const refresh = new Function('repositoryRoot', 'resolve', 'existsSync', 'readFileSync', 'refreshStandaloneIndexes',
      'normalizedTextHash', 'sha256', 'queryDocumentSchemaVersion', 'compiledIndexSchemaVersion',
      writer + '; return database => [refreshQueryLayer(database), refreshCompiledIndexes(database).refreshed];')(
      root, resolve, existsSync, readFileSync, refreshStandaloneIndexes, hash, hash, 'test', 'test');
    database.exec(`
      CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE query_documents(category,record_key,path,source_path,record_kind,source_ordinal,payload_json);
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
    rmSync(resolve(generated, 'frontend-contract-index.json'));
    rmSync(resolve(generated, 'frontend-index.json'));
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
