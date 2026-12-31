import { isUtf8 } from 'node:buffer';
import { hash as digest, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { findLexicalCandidates, findWeightedIdentityCandidates } from './code-graph-candidates.mjs';
import { contextDocumentCount, searchContextBatch } from './code-graph-batch.mjs';
import { captureIndexSources, readStandaloneIndexSource, refreshStandaloneIndexes, queryStandaloneIndex, querySecurityEvidence } from './code-graph-index-query.mjs';
import { englishMorphologicalVariants } from './code-graph-query-terms.mjs';
import { findIdentityCandidates } from './code-graph-identity.mjs';
import { expandSearchText, prefetchContextCatalog, readContextCatalog, refreshContextSearch, contextRowRange, hasDenseContextProjection } from './code-graph-context-projection.mjs';
import { runGraphProcess } from './code-graph-process.mjs';
import { extractWithRoslyn, resolveRoslynRuntime } from './code-graph-dotnet-runtime.mjs';
import { buildStableSnapshot, changeSetFingerprint, collectGraphInputs, csharpExtractionRequest, frontendResourceKind, inventoryThreads, joinGraphTasks, prefetchTrackedPaths, prepareGraphProjections } from './code-graph-inputs.mjs';
import { discoverProjectOwnership, inspectProjectionOwnership } from './code-graph-maintenance.mjs';
import { traceCandidateMatchesScope } from './code-graph-trace-scope.mjs';
import { createFrontendTraceSourceReader } from './code-graph-frontend-trace.mjs';
import { applicationRoleIdentity, completeFileIdentityMatches, completeReadSubject, compoundModuleMention, exactFileIdentity, directIdentifierTermMatchesMinimum, fullyNamedRole, hyphenatedIdentifierTerms, implicitImplementationIntent, isModuleEntryPointQuery, namedQuerySubject, namedServiceAction, rankingModuleIdentity, rankingPathIdentities, relatedComponentStyle, testIdentityWeights } from './code-graph-path-layout.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const defaultDatabasePath = resolve(repositoryRoot, '.artifacts/llm-wiki/code-graph/code-graph.sqlite');
const parserVersion = '15-named-import-function-consumers-v2';
const contextSearchSchemaVersion = '10';
const compiledIndexSchemaVersion = '4';
const queryDocumentSchemaVersion = '11';
const typescriptExtractor = resolve(repositoryRoot, '.llm-wiki/tools/typescript-extractor.mjs');
const dependencyRoot = process.env.LLM_WIKI_READ_ONLY_SOURCE_ROOT
  ? resolve(process.env.LLM_WIKI_READ_ONLY_SOURCE_ROOT)
  : repositoryRoot;
const contextSearchRankingPath = resolve(repositoryRoot, '.llm-wiki/policies/context-search-ranking.json');
const contextSearchRankingText = readFileSync(contextSearchRankingPath, 'utf8');
const contextSearchRanking = JSON.parse(contextSearchRankingText);
if (contextSearchRanking.schemaVersion !== 1) throw new Error(`Unsupported context-search ranking schema: ${contextSearchRanking.schemaVersion}`);
const graphProfileDirectory = process.env.LLM_WIKI_GRAPH_PROFILE_DIRECTORY;
const graphProfileStarted = performance.now();
const graphPhaseMs = {};
let writerProfile;
let roslynMode;
function recordGraphPhase(name, started) {
  if (graphProfileDirectory || options.timings === 'true') graphPhaseMs[name] = (graphPhaseMs[name] ?? 0) + performance.now() - started;
}

function graphDependencyInputs(result) {
  return {
    parserVersion,
    contextSearchSchemaVersion,
    files: result.files,
    symbols: result.symbols,
    tokens: result.tokens,
    typedEdges: result.typedEdges,
    contextSearchFingerprint: result.contextSearch?.fingerprint ?? null,
    compiledIndexFingerprint: result.compiledIndexes?.fingerprint ?? null,
    standaloneIndexFingerprint: sha256(JSON.stringify(result.compiledIndexes?.standaloneIndexes ?? [])),
    standaloneImplementationFingerprint: sha256(readFileSync(resolve(import.meta.dirname, 'code-graph-index-query.mjs'), 'utf8')),
    contextSearchRankingFingerprint: sha256(contextSearchRankingText),
    rankingImplementationFingerprint: sha256(
      readFileSync(resolve(import.meta.dirname, 'code-graph.mjs'), 'utf8')
      + readFileSync(resolve(import.meta.dirname, 'code-graph-path-layout.mjs'), 'utf8')
      + readFileSync(resolve(import.meta.dirname, 'code-graph-query-terms.mjs'), 'utf8')
      + readFileSync(resolve(import.meta.dirname, 'code-graph-identity.mjs'), 'utf8')),
    ownershipImplementationFingerprint: sha256(readFileSync(resolve(import.meta.dirname, 'code-graph-maintenance.mjs'), 'utf8')),
    changeSetFingerprint: result.changeSetFingerprint ?? null,
  };
}

function graphDependencyFingerprintPath(databasePath) {
  return databasePath === defaultDatabasePath
    ? resolve(dirname(databasePath), 'code-graph.fingerprint')
    : `${databasePath}.fingerprint`;
}

async function withBuildLock(callback, lockTiming = () => {}, signal, readPublication) {
  const lockStarted = performance.now();
  const lockPath = resolve(repositoryRoot, '.artifacts/llm-wiki/code-graph/build.lock');
  const ownerPath = resolve(lockPath, 'owner.json');
  const ownerToken = randomUUID();
  mkdirSync(dirname(lockPath), { recursive: true });
  const timeoutMs = Number(process.env.LLM_WIKI_GRAPH_LOCK_TIMEOUT_MS ?? 300_000);
  const staleMs = Number(process.env.LLM_WIKI_GRAPH_LOCK_STALE_MS ?? 300_000);
  const deadline = Date.now() + timeoutMs;
  let waited = false;
  const tryReuse = async () => {
    const waitedMs = performance.now() - lockStarted;
    const current = await readPublication();
    signal?.throwIfAborted();
    if (current) lockTiming(waitedMs);
    return current;
  };
  while (true) {
    signal?.throwIfAborted();
    // Validate a completed publication concurrently with other waiters.
    if (waited && readPublication && !existsSync(lockPath)) {
      const current = await tryReuse();
      if (current) return current;
      readPublication = undefined;
    }
    try {
      mkdirSync(lockPath);
      writeFileSync(ownerPath, JSON.stringify({ pid: process.pid, token: ownerToken, createdAtUtc: new Date().toISOString() }));
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        let owner;
        try { owner = JSON.parse(readFileSync(ownerPath, 'utf8')); } catch { owner = undefined; }
        const ownerAlive = Number.isInteger(owner?.pid) && isProcessAlive(owner.pid);
        const staleWithoutLiveOwner = !ownerAlive && (Number.isInteger(owner?.pid) || Date.now() - statSync(lockPath).mtimeMs > staleMs);
        if (staleWithoutLiveOwner) {
          rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch (statError) {
        if (statError.code !== 'ENOENT') throw statError;
        continue;
      }
      // A WAL snapshot may already match even during a different build.
      // Probe only on first contention. Never repeat Git scans while polling.
      if (!waited && readPublication) {
        const current = await tryReuse();
        if (current) return current;
        waited = true;
        continue;
      }
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for code graph build lock: ${lockPath}`);
      waited = true;
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
  }
  try {
    lockTiming(performance.now() - lockStarted);
    return await callback();
  } finally {
    try {
      const owner = JSON.parse(readFileSync(ownerPath, 'utf8'));
      if (owner.token === ownerToken && owner.pid === process.pid) rmSync(lockPath, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

async function extractCSharp(database, candidates, inputSent) {
  if (candidates.length === 0) return new Map();
  const roslynDll = await resolveRoslynRuntime(repositoryRoot, { signal: graphCancellation.signal });
  const request = csharpExtractionRequest(database, candidates, path => existsSync(resolve(repositoryRoot, path)));
  const { records, mode } = await extractWithRoslyn(roslynDll, repositoryRoot, request,
    { primary: databasePath === defaultDatabasePath, signal: graphCancellation.signal, inputSent });
  roslynMode = mode;
  return new Map(records.map((result) => [result.path, { language: 'csharp', ...result, projectReferences: [] }]));
}

async function extractTypeScript(candidates, inputSent, parallel) {
  const paths = candidates.map((item) => item.path);
  if (paths.length === 0) return new Map();
  const outputBudget = { bytes: 0 };
  const extractBatch = async batch => JSON.parse(await runGraphProcess(process.execPath, [typescriptExtractor], {
    cwd: repositoryRoot, input: JSON.stringify({ paths: batch }), inputSent, outputBudget,
    maxBuffer: 128 * 1024 * 1024, signal: graphCancellation.signal,
  }));
  // Each syntax tree is independent. Restore input order even if the second
  // half finishes first. Small batches avoid a second compiler startup.
  const middle = Math.floor(paths.length / 2);
  const records = parallel && paths.length >= 2048
    ? (await joinGraphTasks(() => extractBatch(paths.slice(0, middle)), () => extractBatch(paths.slice(middle)))).flat()
    : await extractBatch(paths);
  return new Map(records.map(result => [result.path, result]));
}

function assertTypeScriptCompilerAvailable() {
  try {
    createRequire(resolve(dependencyRoot, 'FoodDiary.Web.Client/package.json')).resolve('typescript');
  } catch {
    throw new Error(
      'TypeScript extraction prerequisite is missing. Run `npm ci` in FoodDiary.Web.Client for a full graph build, '
      + 'or use graph-build -BackendOnlyRefresh and a backend-only Wiki route.',
    );
  }
}

let repositoryPathsCache;

function parseRepositoryPaths(output) {
  return output
    .split('\0')
    .map((path) => path.replaceAll('\\', '/'))
    .filter(Boolean);
}

function repositoryPaths() {
  // Standalone plans and audits have no writer snapshot.
  return repositoryPathsCache ??= parseRepositoryPaths(execFileSync('git',
    ['-C', repositoryRoot, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000 }));
}

function readGit(args) {
  return new Promise((accept, reject) => {
    execFile('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000, windowsHide: true,
      signal: graphCancellation.signal }, (error, stdout) => error ? reject(error) : accept(stdout));
  });
}

async function changeSetSnapshot() {
  const [revision, status] = await joinGraphTasks(
    () => readGit(['-C', repositoryRoot, 'rev-parse', 'HEAD']),
    () => readGit(['-c', 'core.fsmonitor=false', '--no-optional-locks', '-C', repositoryRoot, 'status',
      '--porcelain=v1', '-z', '--untracked-files=all']));
  const head = revision.trim();
  const records = status.split('\0').filter(Boolean);
  const changedPaths = new Set();
  const untrackedPaths = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (record.length < 4) continue;
    const changeStatus = record.slice(0, 2);
    const path = record.slice(3).replaceAll('\\', '/');
    changedPaths.add(path);
    if (changeStatus === '??') untrackedPaths.push(path);
    if ((['R', 'C'].includes(changeStatus[0]) || ['R', 'C'].includes(changeStatus[1])) && index + 1 < records.length) {
      index += 1;
      if (changeStatus[0] === 'R' || changeStatus[1] === 'R') {
        changedPaths.add(records[index].replaceAll('\\', '/'));
      }
    }
  }
  // Git identities are case-sensitive. UTF-16 ordinal ordering matches the MCP
  // snapshot without locale-sensitive or expanding Unicode case conversions.
  const orderedPaths = [...changedPaths].sort();
  const fingerprint = changeSetFingerprint(repositoryRoot, head, status, orderedPaths);
  return { head, fingerprint, changedPaths: orderedPaths, untrackedPaths };
}

function gitPaths() {
  return repositoryPaths()
    .filter((path) => /\.(?:cs|csproj|props|targets|ts|js|mjs|cjs|html|ps1|conf)$/.test(path)
      || /^(?:FoodDiary\.[\w.]+|Services\/[\w-]+\/FoodDiary\.[\w.]+)\/Dockerfile$/.test(path)
      || /^(?:infra\/observability|scripts\/(?:ci|deploy)|Services\/BugTriage\/(?:deployment|worker))\/\w+\.py$/.test(path)
      || frontendResourceKind(path)
      || /(^|\/)(?:appsettings(?:\.[^.\/]+)?|package|angular|backend-modules|module-dependencies)\.json$/.test(path)
      || /^\.llm-wiki\/policies\/[^/]+\.json$/.test(path)
      || /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)
      || /^docker-compose(?:\.[^/]*)?\.ya?ml$/.test(path)
      || /^nginx(?:\.conf|\/)/.test(path))
    .filter((path) => !/(^|\/)(?:bin|obj|node_modules|\.artifacts|TestResults)(\/|$)/.test(path))
    .filter((path) => !/\.(?:Designer|g)\.cs$/.test(path) && !/ModelSnapshot\.cs$/.test(path));
}

function sha256(text) {
  return digest('sha256', text);
}

function normalizedTextHash(text) {
  return sha256(text.replaceAll('\r\n', '\n'));
}

function lineAt(text, offset) {
  let line = 1;
  for (let index = 0; index < offset; index += 1) if (text.charCodeAt(index) === 10) line += 1;
  return line;
}

function languageOf(path) {
  const resource = frontendResourceKind(path);
  if (resource) return resource;
  const extension = extname(path);
  if (extension === '.py') return 'python';
  if (basename(path) === 'Dockerfile') return 'dockerfile';
  if (extension === '.cs') return 'csharp';
  if (extension === '.ps1') return 'powershell';
  if (['.csproj', '.props', '.targets'].includes(extension)) return 'msbuild';
  if (extension === '.html') return 'html';
  if (extension === '.json') return 'json';
  if (extension === '.yml' || extension === '.yaml') return 'yaml';
  if (extension === '.conf' || path.startsWith('nginx/')) return 'configuration';
  return 'typescript';
}

function extract(path, text) {
  const language = languageOf(path);
  const symbols = [];
  const tokens = new Set();
  const projectReferences = [];
  const edges = [];
  if (language === 'scss' || language === 'localization') {
    return { language, symbols, tokens: [], projectReferences, edges };
  }
  const addEdges = (pattern, kind, targetGroup = 'target', confidence = 'high') => {
    for (const match of text.matchAll(pattern)) {
      const target = match.groups?.[targetGroup];
      if (!target) continue;
      edges.push({ kind, target, line: lineAt(text, match.index), evidence: match[0].trim(), confidence });
    }
  };
  const addMatches = (pattern, kindGroup = 'kind', nameGroup = 'name') => {
    for (const match of text.matchAll(pattern)) {
      symbols.push({ kind: match.groups[kindGroup], name: match.groups[nameGroup], line: lineAt(text, match.index) });
    }
  };

  // Operational sources contribute declaration names, never environment
  // values, command arguments, literal strings or their uppercase tokens.
  if (language === 'python') {
    addMatches(/^(?:async[ \t]+)?(?<kind>class|def)[ \t]+(?<name>[A-Za-z_]\w*)/gm);
  } else if (language === 'dockerfile') {
    addMatches(/^(?<kind>FROM)[ \t]+[^\r\n]*?[ \t]+AS[ \t]+(?<name>[\w.-]+)[ \t]*$/gmi);
  } else if (language === 'csharp') {
    addMatches(/^[ \t]*(?:(?:public|internal|protected|private|file)\s+)?(?:(?:sealed|abstract|static|partial|readonly|required)\s+)*(?<kind>class|interface|record(?:\s+struct)?|struct|enum)\s+(?<name>[A-Za-z_]\w*)/gm);
    for (const match of text.matchAll(/^[ \t]*(?:public|internal|protected|private)\s+(?:static\s+|virtual\s+|override\s+|async\s+|sealed\s+|new\s+)*(?:[\w.<>,?\[\]]+\s+)+(?<name>[A-Za-z_]\w*)\s*\(/gm)) {
      symbols.push({ kind: 'method', name: match.groups.name, line: lineAt(text, match.index) });
    }
    addEdges(/^\s*using\s+(?<target>[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+)\s*;/gm, 'namespace-import');
    addEdges(/\.Add(?:Scoped|Transient|Singleton|KeyedScoped|KeyedTransient|KeyedSingleton)\s*<\s*(?<target>[A-Za-z_]\w*)/g, 'di-service');
    addEdges(/\.Add(?:Scoped|Transient|Singleton|KeyedScoped|KeyedTransient|KeyedSingleton)\s*<\s*[A-Za-z_]\w*\s*,\s*(?<target>[A-Za-z_]\w*)/g, 'di-implementation');
    addEdges(/(?:IRequestHandler|ICommandHandler|IQueryHandler|INotificationHandler)\s*<\s*(?<target>[A-Za-z_]\w*)/g, 'mediator-handler');
    addEdges(/\b(?:Send|Publish)\s*\(\s*new\s+(?<target>[A-Za-z_]\w*)/g, 'mediator-dispatch', 'target', 'medium');
    addEdges(/\.(?:MapGet|MapPost|MapPut|MapPatch|MapDelete)\s*\(\s*["'`](?<target>[^"'`]+)["'`]/g, 'http-route');
    addEdges(/\[(?:HttpGet|HttpPost|HttpPut|HttpPatch|HttpDelete)(?:\(\s*["'`](?<target>[^"'`]+)["'`])?/g, 'http-attribute', 'target', 'medium');
    addEdges(/migrationBuilder\.(?:CreateTable|DropTable|RenameTable)\s*\(\s*name:\s*["'](?<target>[^"']+)["']/g, 'migration-table');
    addEdges(/migrationBuilder\.(?:AddColumn|DropColumn|RenameColumn|AlterColumn)[^;]*?table:\s*["'](?<target>[^"']+)["']/gs, 'migration-column');
  } else if (language === 'typescript') {
    addMatches(/^[ \t]*(?:export\s+)?(?:default\s+)?(?:abstract\s+|declare\s+)?(?<kind>class|interface|type|enum|function)\s+(?<name>[A-Za-z_$][\w$]*)/gm);
    for (const match of text.matchAll(/selector\s*:\s*['"](?<name>[^'"]+)['"]/g)) {
      symbols.push({ kind: 'selector', name: match.groups.name, line: lineAt(text, match.index) });
    }
    addEdges(/from\s+['"](?<target>[^'"]+)['"]/g, 'module-import');
    addEdges(/(?:loadComponent|loadChildren)\s*:\s*\(\)\s*=>\s*import\(['"](?<target>[^'"]+)['"]\)/g, 'angular-lazy-route');
    addEdges(/\.(?:get|post|put|patch|delete)\s*(?:<[^>]+>)?\s*\(\s*[`'"](?<target>[^`'"]+)[`'"]/g, 'http-client', 'target', 'medium');
  } else if (language === 'html') {
    for (const match of text.matchAll(/<(?<name>(?:fd|app)-[a-z0-9-]+)/g)) {
      tokens.add(match.groups.name);
      edges.push({ kind: 'template-component', target: match.groups.name, line: lineAt(text, match.index), evidence: match[0], confidence: 'high' });
    }
  } else if (language === 'msbuild') {
    for (const match of text.matchAll(/<ProjectReference\s+Include="(?<name>[^"]+)"/g)) {
      projectReferences.push(match.groups.name.replaceAll('\\', '/'));
      edges.push({ kind: 'project-reference', target: match.groups.name.replaceAll('\\', '/'), line: lineAt(text, match.index), evidence: match[0].trim(), confidence: 'high' });
    }
  } else if (language === 'json') {
    addEdges(/"(?<target>[A-Za-z_][A-Za-z0-9_.:-]*)"\s*:/g, 'configuration-key');
  } else if (language === 'yaml') {
    addEdges(/^\s*(?<target>[A-Za-z_][A-Za-z0-9_.-]*)\s*:/gm, 'configuration-key');
    addEdges(/\buses\s*:\s*(?<target>[^\s#]+)/g, 'workflow-action');
  } else if (language === 'powershell') {
    for (const match of text.matchAll(/^\s*function\s+(?<name>[A-Za-z_][\w-]*)/gmi)) {
      symbols.push({ kind: 'function', name: match.groups.name, line: lineAt(text, match.index) });
    }
  }

  if (language !== 'python' && language !== 'dockerfile') {
    for (const match of text.matchAll(/\b[A-Za-z_$][A-Za-z0-9_$]{2,}\b/g)) {
      const token = match[0];
      if (/^[A-ZI]/.test(token) || token.endsWith('Async')) tokens.add(token);
    }
  }
  if (/(^|\/)(?:tests?|[^/]+\.Tests?)(\/|$)|\.(?:spec|test)\.(?:ts|js)$|(^|\/)test_\w+\.py$/.test(path)) {
    edges.push({ kind: 'test-ownership', target: path, line: 1, evidence: path, confidence: 'high' });
  }
  return { language, symbols, tokens: [...tokens], projectReferences, edges };
}

function openDatabase(databasePath) {
  mkdirSync(dirname(databasePath), { recursive: true });
  let database;
  try {
    database = new DatabaseSync(databasePath);
    database.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS files(
      id INTEGER PRIMARY KEY,
      path TEXT NOT NULL UNIQUE,
      language TEXT NOT NULL,
      size INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      content_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS symbols(
      id INTEGER PRIMARY KEY,
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      line INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS file_tokens(
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      token TEXT NOT NULL,
      PRIMARY KEY(file_id, token)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS project_references(
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      target_path TEXT NOT NULL,
      PRIMARY KEY(file_id, target_path)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS typed_edges(
      file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      target TEXT NOT NULL,
      line INTEGER NOT NULL,
      evidence TEXT NOT NULL,
      confidence TEXT NOT NULL,
      PRIMARY KEY(file_id, kind, target, line)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS query_documents(
      category TEXT NOT NULL,
      record_key TEXT NOT NULL,
      path TEXT NOT NULL,
      source_path TEXT NOT NULL,
      record_kind TEXT NOT NULL DEFAULT '',
      source_ordinal INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      PRIMARY KEY(category, record_key, path)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS compiled_indexes(
      index_name TEXT PRIMARY KEY,
      source_path TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      payload_json TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS compiled_index_records(
      index_name TEXT NOT NULL,
      record_kind TEXT NOT NULL,
      record_key TEXT NOT NULL,
      path TEXT NOT NULL,
      source_ordinal INTEGER NOT NULL,
      search_text TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY(index_name, record_kind, record_key, path)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS ix_symbols_name ON symbols(name COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS ix_symbols_file ON symbols(file_id);
    CREATE INDEX IF NOT EXISTS ix_tokens_token ON file_tokens(token COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS ix_edges_kind_target ON typed_edges(kind, target COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS ix_query_documents_category_path ON query_documents(category, path COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS ix_compiled_index_records_kind_path ON compiled_index_records(index_name, record_kind, path COLLATE NOCASE);
  `);
    const storedSearchSchemaVersion = database.prepare("SELECT value FROM metadata WHERE key='context_search_schema_version'").get()?.value;
    if (storedSearchSchemaVersion !== contextSearchSchemaVersion) {
      database.exec('DROP TABLE IF EXISTS context_search');
      database.exec('DROP TABLE IF EXISTS context_search_features');
      database.exec('DROP TABLE IF EXISTS context_search_identity');
    }
    database.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS context_search USING fts5(
      record_type UNINDEXED,
      record_key UNINDEXED,
      path,
      source_path UNINDEXED,
      category UNINDEXED,
      title,
      body,
      tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS context_search_identity USING fts5(
      path, title, tokenize = 'unicode61 remove_diacritics 2'
    );
    CREATE TABLE IF NOT EXISTS context_search_features(
      context_rowid INTEGER PRIMARY KEY,
      record_type TEXT NOT NULL,
      path TEXT NOT NULL,
      layer TEXT NOT NULL,
      module TEXT NOT NULL,
      role TEXT NOT NULL,
      is_test INTEGER NOT NULL,
      extension TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_context_search_features_layer_role
      ON context_search_features(layer, role, is_test);
    CREATE INDEX IF NOT EXISTS ix_context_search_features_module
      ON context_search_features(module, is_test);
    CREATE INDEX IF NOT EXISTS ix_context_search_features_extension
      ON context_search_features(extension, role);
  `);
    if (storedSearchSchemaVersion !== contextSearchSchemaVersion) {
      database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
        .run('context_search_schema_version', contextSearchSchemaVersion);
    }
    const ensureColumn = (table, column, definition) => {
      if (!database.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    };
    ensureColumn('symbols', 'symbol_id', 'TEXT');
    ensureColumn('typed_edges', 'target_id', 'TEXT');
    ensureColumn('query_documents', 'record_kind', "TEXT NOT NULL DEFAULT ''");
    ensureColumn('query_documents', 'source_ordinal', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn('query_documents', 'search_key', 'TEXT');
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS ix_query_documents_search_key ON query_documents(search_key) WHERE search_key IS NOT NULL');
    ensureColumn('compiled_index_records', 'source_ordinal', 'INTEGER NOT NULL DEFAULT 0');
    database.exec('CREATE INDEX IF NOT EXISTS ix_symbols_symbol_id ON symbols(symbol_id); CREATE INDEX IF NOT EXISTS ix_edges_target_id ON typed_edges(target_id);');
    return database;
  } catch (error) {
    try { database?.close(); } catch { /* Preserve the original SQLite failure. */ }
    throw error;
  }
}

function isDatabaseCorruption(error) {
  const sqliteCode = Number(error?.errcode ?? error?.sqliteErrorCode);
  return sqliteCode === 11
    || sqliteCode === 26
    || /database disk image is malformed|database corruption|file is not a database/i.test(String(error?.message ?? ''));
}

function quarantineCorruptDatabase(databasePath) {
  const suffix = `.corrupt-${new Date().toISOString().replaceAll(/[^0-9]/g, '')}-${randomUUID()}`;
  const quarantinedPaths = [];
  try {
    for (const sourcePath of [
      databasePath,
      `${databasePath}-wal`,
      `${databasePath}-shm`,
      graphDependencyFingerprintPath(databasePath),
    ]) {
      if (!existsSync(sourcePath)) continue;
      const quarantinePath = `${sourcePath}${suffix}`;
      renameSync(sourcePath, quarantinePath);
      quarantinedPaths.push(quarantinePath);
    }
  } catch (error) {
    for (const quarantinePath of quarantinedPaths.toReversed()) {
      const sourcePath = quarantinePath.slice(0, -suffix.length);
      if (!existsSync(sourcePath) && existsSync(quarantinePath)) renameSync(quarantinePath, sourcePath);
    }
    throw error;
  }
  return quarantinedPaths;
}

function openDatabaseForBuild(databasePath) {
  try {
    return { database: openDatabase(databasePath), recoveredFromCorruption: false, quarantinedPaths: [] };
  } catch (error) {
    if (!isDatabaseCorruption(error) || dirname(databasePath) !== dirname(defaultDatabasePath)) throw error;
    const quarantinedPaths = quarantineCorruptDatabase(databasePath);
    return {
      database: openDatabase(databasePath),
      recoveredFromCorruption: true,
      quarantinedPaths,
    };
  }
}

// Projected catalogues often change by a handful of rows. Replacing the whole
// category dirties all its SQLite indexes and makes the WAL checkpoint dominate
// the refresh. Keep exact rows and remove obsolete keys before inserting any
// replacements: a stable search key can move to a different ordinal.
function reconcileCatalogRows(scope, rows, keyColumns, select, remove, insert, move) {
  const keyOf = row => JSON.stringify(row.slice(0, keyColumns));
  const pending = new Map();
  // Match INSERT OR REPLACE's last-write-wins semantics for duplicate keys.
  for (const row of rows) pending.set(keyOf(row), row);
  // Generated record keys include the public position. When only that
  // position changes, update both fields in one statement. SQLite still
  // maintains the primary key and its secondary indexes.
  const bySearchKey = new Map();
  if (move) for (const row of pending.values()) {
    if (row[6] !== null) bySearchKey.set(row[6], row);
  }
  select.setReturnArrays?.(true);
  for (const result of select.all(scope)) {
    const row = Array.isArray(result) ? result : Object.values(result);
    const key = keyOf(row);
    const next = pending.get(key);
    if (next && row.every((value, i) => value === next[i])) {
      pending.delete(key);
      continue;
    }
    const shifted = bySearchKey.get(row[6]);
    if (shifted && shifted[1] === row[1] && shifted[2] === row[2] &&
        shifted[3] === row[3] && shifted[5] === row[5] &&
        move.run(shifted[0], shifted[4], scope, row[6]).changes === 1) {
      pending.delete(keyOf(shifted));
      continue;
    }
    // A duplicate or reordered entry may still occupy the target slot.
    // Fall back to the normal delete/insert path without evicting its row.
    remove.run(scope, ...row.slice(0, keyColumns));
  }
  for (const row of pending.values()) insert.run(scope, ...row);
}

function reconcileContractEdges(database, edges) {
  // Unlike catalogue documents, edges have no natural unique key. Preserve
  // multiplicity, null declarations and the distinction between tests and code.
  const previous = new Map();
  const select = database.prepare('SELECT rowid, symbol, declaration, consumer, is_test, definition_count FROM module_contract_edges');
  for (const row of select.all()) {
    const key = JSON.stringify([row.symbol, row.declaration, row.consumer, row.is_test, row.definition_count]);
    if (!previous.has(key)) previous.set(key, []);
    previous.get(key).push(row.rowid);
  }
  const insert = database.prepare('INSERT INTO module_contract_edges(symbol, declaration, consumer, is_test, definition_count) VALUES (?, ?, ?, ?, ?)');
  for (const edge of edges) {
    const retained = previous.get(JSON.stringify(edge));
    if (retained?.length) retained.pop();
    else insert.run(...edge);
  }
  const remove = database.prepare('DELETE FROM module_contract_edges WHERE rowid = ?');
  for (const ids of previous.values()) for (const id of ids) remove.run(id);
}

function refreshQueryLayer(database, { byPath }, { frontendOnly = false } = {}) {
  const hasContractTable = database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'module_contract_edges'").get();
  // Store the navigation keys alongside the full query documents, within
  // the same writer transaction. Include every definition of ambiguous types.
  database.exec(`
    CREATE TABLE IF NOT EXISTS module_contract_edges(
      symbol TEXT NOT NULL, declaration TEXT, consumer TEXT NOT NULL,
      is_test INTEGER NOT NULL, definition_count INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_contract_symbol ON module_contract_edges(symbol);
    CREATE INDEX IF NOT EXISTS ix_contract_declaration ON module_contract_edges(declaration);
    CREATE INDEX IF NOT EXISTS ix_contract_consumer ON module_contract_edges(consumer) WHERE is_test = 0;
  `);
  const sources = [
    ['modules', 'docs/architecture/backend-modules.json'],
    ['contracts', '.llm-wiki/generated/backend-contract-index.json'],
    ['frontend-contracts', '.llm-wiki/generated/frontend-contract-index.json'],
    ['risks', '.llm-wiki/generated/quality-index.json'],
    ['runtime', '.llm-wiki/generated/runtime-topology.json'],
    ['sensitive', '.llm-wiki/generated/sensitive-data-index.json'],
    ['domain', '.llm-wiki/generated/domain-data-index.json'],
    ['architecture-health', '.llm-wiki/generated/architecture-health-index.json'],
  ];
  const replaceCategory = database.prepare('DELETE FROM query_documents WHERE category = ?');
  const select = database.prepare(`SELECT record_key, path, source_path, record_kind, source_ordinal, payload_json, search_key
    FROM query_documents WHERE category = ?`);
  const remove = database.prepare('DELETE FROM query_documents WHERE category = ? AND record_key = ? AND path = ?');
  const move = database.prepare(`UPDATE OR IGNORE query_documents SET record_key = ?, source_ordinal = ?
    WHERE category = ? AND search_key = ?`);
  const insert = database.prepare(`
    INSERT OR REPLACE INTO query_documents(category, record_key, path, source_path, record_kind, source_ordinal, payload_json, search_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const schemaChanged = database.prepare("SELECT value FROM metadata WHERE key = 'query_document_schema_version'").get()?.value !== queryDocumentSchemaVersion;
  let refreshed = 0;
  for (const [category, sourcePath] of sources) {
    if (frontendOnly && category !== 'frontend-contracts') continue;
    const source = byPath.get(sourcePath);
    const metadataKey = 'query_source:' + category;
    if (source === null) {
      if (category === 'contracts') database.exec('DELETE FROM module_contract_edges');
      const records = replaceCategory.run(category).changes;
      const hashes = database.prepare('DELETE FROM metadata WHERE key = ?').run(metadataKey).changes;
      if (records || hashes) refreshed += 1;
      continue;
    }
    const { contentHash } = source;
    if (!schemaChanged && (category !== 'contracts' || hasContractTable) &&
        database.prepare('SELECT value FROM metadata WHERE key = ?').get(metadataKey)?.value === contentHash) continue;
    const document = JSON.parse(source.text);
    const records = [];
    if (category === 'modules') {
      for (const [ordinal, [name, value]] of Object.entries(document.modules ?? {}).entries()) records.push({ key: name, path: value?.sourceMappings?.applicationProjects?.[0] ?? '', kind: 'module', ordinal, value: { name, ...value } });
    } else if (category === 'contracts') {
      let ordinal = 0;
      for (const value of document.contracts ?? []) records.push({ key: value.id ?? value.name ?? value.symbol ?? JSON.stringify(value), path: value.path ?? value.sourcePath ?? '', kind: 'contract', ordinal: ordinal++, value });
      const edges = [];
      for (const value of document.consumerEdges ?? []) {
        records.push({ ordinalPrefix: `consumer:${value.contract ?? ''}:${value.consumerPath ?? ''}`, path: value.consumerPath ?? '', kind: 'consumer', ordinal: ordinal++, value });
      }
      // Handler examples support test navigation only. Publishing them as
      // contract documents would turn private implementation edits into API changes.
      const textOnly = new Set((document.textOnlyTestMentions ?? []).map(row => row.contract + ':' + row.consumerPath));
      for (const value of [...(document.consumerEdges ?? []), ...(document.handlerTestEdges ?? [])]) {
        if (value.isTest && textOnly.has(value.contract + ':' + value.consumerPath)) continue;
        const definitions = value.definitionPaths ?? [];
        for (const path of definitions.length ? definitions : [null]) {
          edges.push([value.contract, path, value.consumerPath, value.isTest ? 1 : 0, definitions.length]);
        }
      }
      reconcileContractEdges(database, edges);
    } else if (category === 'frontend-contracts') {
      let ordinal = 0;
      for (const value of document.components ?? []) records.push({ key: `component:${value.class ?? ''}:${value.path ?? ''}`, path: value.path ?? '', kind: 'component', ordinal: ordinal++, value });
      for (const value of document.consumerEdges ?? []) records.push({ ordinalPrefix: `consumer:${value.component ?? ''}:${value.consumerPath ?? ''}`, path: value.consumerPath ?? '', kind: 'consumer', ordinal: ordinal++, value });
      // One call site can select several endpoints (for example Telegram start and start-link).
      const callSites = new Map();
      for (const value of document.apiCalls ?? []) {
        const site = `api-call:${value.path ?? ''}:${value.method ?? ''}:${value.line ?? ordinal}`;
        const occurrence = (callSites.get(site) ?? 0) + 1;
        callSites.set(site, occurrence);
        records.push({ key: occurrence === 1 ? site : `${site}:${occurrence}`, path: value.path ?? '', kind: 'api-call', ordinal: ordinal++, value });
      }
      for (const value of document.translationUsage ?? []) records.push({ ordinalPrefix: `translation:${value.path ?? value.templatePath ?? ''}`, path: value.path ?? value.templatePath ?? '', kind: 'translation', ordinal: ordinal++, value });
    } else if (category === 'risks') {
      let ordinal = 0;
      for (const [recordKind, values] of Object.entries({ hotspot: document.hotspots ?? [], file: document.files ?? [], criticalSymbol: document.criticalSymbols ?? [], debtMarker: document.debtMarkers ?? [] })) {
        for (const value of values) records.push({ ordinalPrefix: `${recordKind}:${value.path ?? ''}:${value.name ?? value.symbol ?? value.line ?? ''}`, path: value.path ?? value.sourcePath ?? '', kind: recordKind, ordinal: ordinal++, value: { recordKind, ...value } });
      }
    } else if (category === 'runtime') {
      let ordinal = 0;
      for (const [recordKind, values] of Object.entries({ composeService: document.composeServices ?? [], hostedService: document.hostedServices ?? [], httpClient: document.httpClients ?? [], webhook: document.webhooks ?? [], recurringJob: document.recurringJobRegistrations ?? [], networkPolicy: document.networkPolicies ?? [] })) {
        for (const value of values) {
          const path = recordKind === 'composeService' ? 'docker-compose.yml' : value.path ?? value.registrationPath ?? '';
          records.push({ ordinalPrefix: `${recordKind}:${path}:${value.name ?? value.contract ?? value.api ?? ''}`, path, kind: recordKind, ordinal: ordinal++, value });
        }
      }
    } else if (category === 'sensitive') {
      let ordinal = 0;
      records.push({ key: 'summary', path: '', kind: 'summary', ordinal: ordinal++, value: document.summary ?? {} });
      for (const [recordKind, values] of Object.entries({ field: document.fields ?? [], boundary: document.boundaryFiles ?? [], potentialLogging: document.potentialLogging ?? [], externalTransfer: document.externalTransfers ?? [] })) {
        for (const value of values) records.push({ ordinalPrefix: `${recordKind}:${value.path ?? ''}:${value.name ?? value.line ?? ''}`, path: value.path ?? '', kind: recordKind, ordinal: ordinal++, value });
      }
    } else if (category === 'domain') {
      let ordinal = 0;
      for (const [recordKind, values] of Object.entries({ domainType: document.domainTypes ?? [], invariant: document.invariants ?? [], persistenceMapping: document.persistenceMappings ?? [] })) {
        for (const value of values) records.push({ ordinalPrefix: `${recordKind}:${value.path ?? ''}:${value.name ?? value.type ?? value.entity ?? value.line ?? ''}`, path: value.path ?? '', kind: recordKind, ordinal: ordinal++, value });
      }
    } else if (category === 'architecture-health') {
      let ordinal = 0;
      for (const [recordKind, values] of Object.entries({ dependencyViolation: document.projectDependencyViolations ?? [], unusedProjectAllowance: document.unusedProjectAllowances ?? [], untrackedProject: document.untrackedProductionProjects ?? [], moduleCycle: document.moduleCycleNodes ?? [], ambiguousContract: document.ambiguousBackendContracts ?? [], unconsumedBackendContract: document.unconsumedBackendContracts ?? [], selectorUnreferenced: document.selectorUnreferencedComponents ?? [], componentWithoutSpec: document.componentsWithoutDirectSpecs ?? [], criticalSymbolWithoutTest: document.criticalSymbolsWithoutTestReferences ?? [], debtMarker: document.explicitDebtMarkers ?? [] })) {
        for (const value of values) records.push({ ordinalPrefix: `${recordKind}:${value.path ?? ''}:${value.name ?? value.class ?? value.module ?? value.line ?? ''}`, path: value.path ?? '', kind: recordKind, ordinal: ordinal++, value });
      }
    }
    const rows = [];
    // Keep catalogue order and public keys intact. Only the writer knows which
    // numbers are generated positions and which are real IDs or source lines.
    const occurrences = new Map();
    for (const record of records) {
      const payload = JSON.stringify(record.value);
      let key = record.key;
      let searchKey = null;
      if (record.ordinalPrefix !== undefined) {
        key = `${record.ordinalPrefix}:${record.ordinal}`;
        const digest = sha256(JSON.stringify([category, record.kind, record.ordinalPrefix, record.path, sourcePath, payload]));
        const occurrence = occurrences.get(digest) ?? 0;
        occurrences.set(digest, occurrence + 1);
        searchKey = `@catalog:${digest}:${occurrence}`;
      }
      rows.push([String(key), String(record.path), sourcePath, record.kind, record.ordinal, payload, searchKey]);
    }
    reconcileCatalogRows(category, rows, 2, select, remove, insert, move);
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)').run(metadataKey, contentHash);
    refreshed += 1;
  }
  database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
    .run('query_document_schema_version', queryDocumentSchemaVersion);
  return refreshed;
}

function refreshCompiledIndexes(database, { byPath, byIndex }) {
  refreshStandaloneIndexes(database, repositoryRoot, undefined, byIndex);
  const sources = [
    ['repository-catalog', '.llm-wiki/generated/repository-catalog.json'],
    ['csharp-symbols', '.llm-wiki/generated/csharp-symbol-index.json'],
    ['frontend', '.llm-wiki/generated/frontend-index.json'],
  ];
  const replaceIndex = database.prepare(`
    INSERT OR REPLACE INTO compiled_indexes(index_name, source_path, content_hash, payload_json)
    VALUES (?, ?, ?, ?)
  `);
  const deleteRecords = database.prepare('DELETE FROM compiled_index_records WHERE index_name = ?');
  const select = database.prepare(`SELECT record_kind, record_key, path, source_ordinal, search_text, payload_json
    FROM compiled_index_records WHERE index_name = ?`);
  const remove = database.prepare(`DELETE FROM compiled_index_records
    WHERE index_name = ? AND record_kind = ? AND record_key = ? AND path = ?`);
  const insertRecord = database.prepare(`
    INSERT OR REPLACE INTO compiled_index_records(index_name, record_kind, record_key, path, source_ordinal, search_text, payload_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  let refreshed = 0;
  const schemaChanged = database.prepare("SELECT value FROM metadata WHERE key = 'compiled_index_schema_version'").get()?.value !== compiledIndexSchemaVersion;
  for (const [indexName, sourcePath] of sources) {
    const source = byPath.get(sourcePath);
    if (source === null) {
      const records = deleteRecords.run(indexName).changes;
      const indexes = database.prepare('DELETE FROM compiled_indexes WHERE index_name = ?').run(indexName).changes;
      if (records || indexes) refreshed += 1;
      continue;
    }
    const { contentHash } = source;
    const existingHash = database.prepare('SELECT content_hash contentHash FROM compiled_indexes WHERE index_name = ?').get(indexName)?.contentHash;
    if (!schemaChanged && existingHash === contentHash) continue;
    const { text } = source;
    const document = JSON.parse(text);
    replaceIndex.run(indexName, sourcePath, contentHash, text);
    const rows = [];
    if (indexName === 'csharp-symbols') {
      for (const [ordinal, symbol] of (document.symbols ?? []).entries()) {
        const recordKey = `${ordinal}:${symbol.name ?? ''}:${symbol.path ?? ''}:${symbol.line ?? ''}`;
        const searchText = `${symbol.name ?? ''} ${symbol.role ?? ''} ${symbol.path ?? ''}`;
        rows.push(['symbol', recordKey, symbol.path ?? '', ordinal, searchText, JSON.stringify(symbol)]);
      }
      for (const [ordinal, registration] of (document.dependencyInjectionRegistrations ?? []).entries()) {
        const recordKey = `${ordinal}:${registration.service ?? ''}:${registration.implementation ?? ''}:${registration.path ?? ''}:${registration.line ?? ''}`;
        const searchText = `${registration.service ?? ''} ${registration.implementation ?? ''} ${registration.path ?? ''}`;
        rows.push(['dependency-injection', recordKey, registration.path ?? '', ordinal, searchText, JSON.stringify(registration)]);
      }
      for (const [ordinal, implementation] of (document.interfaceImplementations ?? []).entries()) {
        const recordKey = `${ordinal}:${implementation.interface ?? ''}:${implementation.implementation ?? ''}:${implementation.path ?? ''}`;
        const searchText = `${implementation.interface ?? ''} ${implementation.implementation ?? ''} ${implementation.path ?? ''}`;
        rows.push(['interface-implementation', recordKey, implementation.path ?? '', ordinal, searchText, JSON.stringify(implementation)]);
      }
    } else if (indexName === 'frontend') {
      for (const [ordinal, feature] of (document.features ?? []).entries()) {
        const recordKey = `${ordinal}:${feature.area ?? ''}:${feature.name ?? ''}:${feature.root ?? ''}`;
        const searchText = [feature.area, feature.name, feature.root, ...(feature.symbols ?? []), ...(feature.routes ?? []), ...(feature.tests ?? [])].filter(Boolean).join(' ');
        rows.push(['feature', recordKey, feature.root ?? '', ordinal, searchText, JSON.stringify(feature)]);
      }
      for (const [ordinal, symbol] of (document.symbols ?? []).entries()) {
        const recordKey = `${ordinal}:${symbol.name ?? ''}:${symbol.path ?? ''}:${symbol.line ?? ''}`;
        const searchText = `${symbol.name ?? ''} ${symbol.role ?? ''} ${symbol.selector ?? ''} ${symbol.path ?? ''}`;
        rows.push(['symbol', recordKey, symbol.path ?? '', ordinal, searchText, JSON.stringify(symbol)]);
      }
      for (const [ordinal, route] of (document.routes ?? []).entries()) {
        const recordKey = `${ordinal}:${route.path ?? ''}:${route.source ?? ''}:${route.line ?? ''}`;
        const searchText = `${route.path ?? ''} ${route.source ?? ''}`;
        rows.push(['route', recordKey, route.source ?? '', ordinal, searchText, JSON.stringify(route)]);
      }
      for (const [ordinal, localization] of (document.localization ?? []).entries()) {
        const recordKey = `${ordinal}:${localization.name ?? ''}`;
        rows.push(['localization', recordKey, localization.name ?? '', ordinal, localization.name ?? '', JSON.stringify(localization)]);
      }
    }
    reconcileCatalogRows(indexName, rows, 3, select, remove, insertRecord);
    refreshed += 1;
  }
  database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
    .run('compiled_index_schema_version', compiledIndexSchemaVersion);
  const indexes = database.prepare(`
    SELECT index_name indexName, source_path sourcePath, content_hash contentHash
    FROM compiled_indexes ORDER BY index_name
  `).all();
  const records = database.prepare(`
    SELECT index_name indexName, record_kind recordKind, COUNT(*) count
    FROM compiled_index_records GROUP BY index_name, record_kind ORDER BY index_name, record_kind
  `).all();
  return {
    refreshed,
    indexes,
    records,
    standaloneIndexes: database.prepare('SELECT index_name indexName, source_path sourcePath, content_hash contentHash FROM standalone_indexes ORDER BY index_name').all(),
    fingerprint: sha256(JSON.stringify(indexes.map((item) => [item.indexName, item.contentHash]))),
  };
}

function normalizedSearchTerms(...values) {
  return [...new Set(values
    .filter(Boolean)
    .flatMap((value) => String(value).toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((term) => term.length >= 2))];
}

function pathsHaveAffinity(path, scopePaths) {
  const normalizedPath = String(path ?? '').replaceAll('\\', '/');
  for (const scopePath of scopePaths) {
    const normalizedScope = scopePath.replaceAll('\\', '/').replace(/\/$/, '');
    const scopeDirectory = /\.[^/]+$/.test(normalizedScope)
      ? normalizedScope.slice(0, normalizedScope.lastIndexOf('/'))
      : normalizedScope;
    if (normalizedPath === normalizedScope
      || normalizedPath.startsWith(`${scopeDirectory}/`)
      || normalizedScope.startsWith(`${normalizedPath.replace(/\/$/, '')}/`)) return true;
    const feature = normalizedScope.match(/\/features\/([^/]+)\//i)?.[1];
    if (feature && normalizedPath.toLocaleLowerCase('en-US').includes(`/features/${feature.toLocaleLowerCase('en-US')}/`)) return true;
  }
  return false;
}

function indexSourceFingerprint(sourcePath) {
  const bytes = readFileSync(resolve(repositoryRoot, sourcePath));
  // Most generated files are LF-only UTF-8. Hash those bytes directly without
  // decoding and re-encoding the whole index. Preserve the original text rules otherwise.
  if (!bytes.includes(13) && isUtf8(bytes)) return { hash: sha256(bytes), length: bytes.length };
  const text = bytes.toString('utf8');
  return { hash: normalizedTextHash(text), length: Buffer.byteLength(text, 'utf8') };
}

// A standalone test plan consumes the catalog and, optionally, frontend
// contract edges. Keep a stale/missing shared projection out of the result
// without rebuilding unrelated source symbols, ownership and search indexes.
function privateTestPlanContext(options) {
  const local = openDatabase(':memory:');
  try {
    const insert = local.prepare('INSERT INTO compiled_indexes(index_name, source_path, content_hash, payload_json) VALUES (?, ?, ?, ?)');
    for (const [name, index] of [['repository-catalog', 'catalog'], ['csharp-symbols', 'symbols'], ['frontend', 'frontend']]) {
      const source = readStandaloneIndexSource(repositoryRoot, index);
      if (!source) return { ready: false, unavailableReason: 'compiled-index-projection-missing' };
      JSON.parse(source.text); // Reject malformed indexes even when only their fingerprints are returned.
      insert.run(name, source.sourcePath, source.contentHash, source.text);
    }
    if (options['include-test-plan-contracts'] === 'true') {
      const source = readStandaloneIndexSource(repositoryRoot, 'frontend-contract');
      if (!source) return { ready: false, unavailableReason: 'task-brief-impact-frontend-contracts-projection-missing' };
      refreshQueryLayer(local, { byPath: new Map([[source.sourcePath, source]]) }, { frontendOnly: true });
    }
    // The normal query re-reads and validates each source hash after capture.
    return compiledContext(local, options);
  } finally {
    local.close();
  }
}

function compiledContext(database, options) {
  const started = performance.now();
  const catalogRow = database.prepare(`
    SELECT source_path sourcePath, content_hash contentHash, payload_json payloadJson
    FROM compiled_indexes WHERE index_name = 'repository-catalog'
  `).get();
  const symbolIndex = database.prepare(`
    SELECT source_path sourcePath, content_hash contentHash
    FROM compiled_indexes WHERE index_name = 'csharp-symbols'
  `).get();
  const frontendIndex = database.prepare(`
    SELECT source_path sourcePath, content_hash contentHash
    FROM compiled_indexes WHERE index_name = 'frontend'
  `).get();
  if (!catalogRow || !symbolIndex || !frontendIndex) {
    return {
      ready: false,
      unavailableReason: 'compiled-index-projection-missing',
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const catalogSource = indexSourceFingerprint(catalogRow.sourcePath);
  const symbolSource = indexSourceFingerprint(symbolIndex.sourcePath);
  const frontendSource = indexSourceFingerprint(frontendIndex.sourcePath);
  if (catalogSource.hash !== catalogRow.contentHash || symbolSource.hash !== symbolIndex.contentHash || frontendSource.hash !== frontendIndex.contentHash) {
    return {
      ready: false,
      unavailableReason: 'compiled-index-projection-stale',
      sourceHashes: {
        repositoryCatalog: { projected: catalogRow.contentHash, current: catalogSource.hash },
        csharpSymbols: { projected: symbolIndex.contentHash, current: symbolSource.hash },
        frontend: { projected: frontendIndex.contentHash, current: frontendSource.hash },
      },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const query = options.query ?? '';
  const module = options.module ?? '';
  const scopePaths = (options.path ?? '').split(';').filter(Boolean);
  const selectionMode = options['compiled-mode'] ?? 'context';
  const includeFrontendFeatures = options['include-frontend-features'] === 'true';
  if (!['context', 'changed-paths', 'brief', 'test-plan'].includes(selectionMode)) {
    throw new Error(`Unsupported compiled-context selection mode: ${selectionMode}`);
  }
  const terms = normalizedSearchTerms(module, query);
  const phrases = [module, query].filter(Boolean).map((value) => value.toLocaleLowerCase('en-US'));
  const catalog = JSON.parse(catalogRow.payloadJson);
  const moduleCatalog = {
    applicationModules: (catalog.applicationModules ?? []).map((item) => ({
      name: item.name,
      dependencies: item.dependencies ?? [],
      origin: item.origin,
      project: item.project,
    })),
    extractedApplicationModules: (catalog.extractedApplicationModules ?? []).map((item) => ({
      name: item.name,
      project: item.project,
    })),
  };
  const verifiedSources = {
    sourceHashes: {
      repositoryCatalog: catalogRow.contentHash,
      csharpSymbols: symbolIndex.contentHash,
      frontend: frontendIndex.contentHash,
    },
    sourceBytesVerified: {
      repositoryCatalog: catalogSource.length,
      csharpSymbols: symbolSource.length,
      frontend: frontendSource.length,
    },
  };
  if (selectionMode === 'brief') {
    // The diff has already normalized the scope. Use this read transaction for
    // both halves, and retry the entire selection if either projection is stale.
    const taskBriefImpact = taskBriefImpactContext(database, scopePaths);
    if (!taskBriefImpact.ready) return taskBriefImpact;
    return {
      ready: true,
      source: 'sqlite-compiled-index',
      selectionMode,
      catalog: moduleCatalog,
      ...verifiedSources,
      taskBriefImpact,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const projectCatalog = {
    ...moduleCatalog,
    dotnet: {
      projects: (catalog.dotnet?.projects ?? []).map((item) => ({
        name: item.name,
        path: item.path,
        isTestProject: item.isTestProject,
      })),
    },
  };
  if (selectionMode === 'test-plan') {
    // Diff ranks all matching projects before taking the test projects.
    // Read scoped component consumers in this snapshot only if requested.
    const impact = options['include-test-plan-contracts'] === 'true'
      ? taskBriefImpactContext(database, scopePaths, { frontendOnly: true })
      : undefined;
    if (impact && !impact.ready) return impact;
    if (impact) {
      verifiedSources.sourceHashes.frontendContract = impact.sourceHashes.frontendContract;
      verifiedSources.sourceBytesVerified.frontendContract = impact.sourceBytesVerified;
    }
    return {
      ready: true,
      source: 'sqlite-compiled-index',
      selectionMode,
      catalog: projectCatalog,
      frontendContracts: impact?.groups.frontendContract,
      ...verifiedSources,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const matchedModule = (() => {
    if (!module) return undefined;
    return [...(catalog.applicationModules ?? []), ...(catalog.extractedApplicationModules ?? [])]
      .find((item) => String(item.name ?? '').toLocaleLowerCase('en-US') === module.toLocaleLowerCase('en-US'))
      ?? [...(catalog.applicationModules ?? []), ...(catalog.extractedApplicationModules ?? [])]
        .find((item) => String(item.name ?? '').toLocaleLowerCase('en-US').includes(module.toLocaleLowerCase('en-US')));
  })();
  const moduleProjectDirectory = matchedModule?.project
    ? String(matchedModule.project).replaceAll('\\', '/').replace(/\/[^/]+$/, '')
    : '';
  let rows;
  let selected;
  let frontendRows;
  let frontendSelected;
  let scannedRecords;
  if (selectionMode === 'changed-paths') {
    scannedRecords = database.prepare(`
      SELECT COUNT(*) count FROM compiled_index_records
      WHERE index_name = 'csharp-symbols' AND record_kind = 'symbol'
    `).get().count + database.prepare(`
      SELECT COUNT(*) count FROM compiled_index_records
      WHERE index_name = 'frontend' AND record_kind = 'symbol'
    `).get().count;
    if (includeFrontendFeatures) {
      scannedRecords += database.prepare(`
        SELECT COUNT(*) count FROM compiled_index_records
        WHERE index_name = 'frontend' AND record_kind = 'feature'
      `).get().count;
    }
    if (scopePaths.length === 0) {
      rows = [];
      frontendRows = [];
    } else {
      const placeholders = scopePaths.map(() => '?').join(', ');
      rows = database.prepare(`
        SELECT record_kind recordKind, path, search_text searchText, payload_json payloadJson
        FROM compiled_index_records
        WHERE index_name = 'csharp-symbols' AND record_kind = 'symbol' AND path IN (${placeholders})
        ORDER BY source_ordinal
      `).all(...scopePaths);
      frontendRows = database.prepare(`
        SELECT record_kind recordKind, path, search_text searchText, payload_json payloadJson
        FROM compiled_index_records
        WHERE index_name = 'frontend' AND record_kind = 'symbol' AND path IN (${placeholders})
        ORDER BY source_ordinal
      `).all(...scopePaths);
    }
    if (includeFrontendFeatures) {
      frontendRows.push(...database.prepare(`
        SELECT record_kind recordKind, path, search_text searchText, payload_json payloadJson
        FROM compiled_index_records
        WHERE index_name = 'frontend' AND record_kind = 'feature'
        ORDER BY source_ordinal
      `).all());
    }
    selected = rows;
    frontendSelected = frontendRows;
  } else {
    rows = database.prepare(`
      SELECT record_kind recordKind, path, search_text searchText, payload_json payloadJson
      FROM compiled_index_records
      WHERE index_name = 'csharp-symbols' AND record_kind IN ('symbol', 'dependency-injection')
      ORDER BY record_kind, source_ordinal
    `).all();
    frontendRows = database.prepare(`
      SELECT record_kind recordKind, path, search_text searchText, payload_json payloadJson
      FROM compiled_index_records
      WHERE index_name = 'frontend' AND record_kind IN ('feature', 'symbol', 'route', 'localization')
      ORDER BY record_kind, source_ordinal
    `).all();
    scannedRecords = rows.length + frontendRows.length;
    selected = rows.filter((row) => {
      const searchable = row.searchText.toLocaleLowerCase('en-US');
      const textMatch = terms.some((term) => searchable.includes(term))
        || phrases.some((phrase) => searchable.includes(phrase));
      const scopeMatch = pathsHaveAffinity(row.path, scopePaths);
      const moduleMatch = moduleProjectDirectory && (row.path === moduleProjectDirectory || row.path.startsWith(`${moduleProjectDirectory}/`));
      return textMatch || scopeMatch || moduleMatch;
    });
    const localizationTerms = new Set(['i18n', 'locale', 'localization', 'translation']);
    frontendSelected = frontendRows.filter((row) => {
      const searchable = row.searchText.toLocaleLowerCase('en-US');
      const textMatch = terms.some((term) => searchable.includes(term))
        || phrases.some((phrase) => searchable.includes(phrase));
      const scopeMatch = pathsHaveAffinity(row.path, scopePaths);
      const localizationMatch = row.recordKind === 'localization' && terms.some((term) => localizationTerms.has(term));
      return textMatch || scopeMatch || localizationMatch;
    });
  }
  const contextCatalog = {
    ...projectCatalog,
    frontend: {
      projects: (catalog.frontend?.projects ?? []).map((item) => ({
        name: item.name,
        projectType: item.projectType,
        root: item.root,
        sourceRoot: item.sourceRoot,
      })),
    },
    http: {
      controllers: (catalog.http?.controllers ?? []).map((item) => ({
        name: item.name,
        path: item.path,
        routePrefix: item.routePrefix,
        endpoints: (item.endpoints ?? []).map((endpoint) => ({
          verb: endpoint.verb,
          route: endpoint.route,
          line: endpoint.line,
        })),
      })),
    },
    knowledgeSources: {
      agentGuides: catalog.knowledgeSources?.agentGuides ?? [],
    },
  };
  return {
    ready: true,
    source: 'sqlite-compiled-index',
    selectionMode,
    catalog: contextCatalog,
    symbols: selected.filter((row) => row.recordKind === 'symbol').map((row) => JSON.parse(row.payloadJson)),
    dependencyInjectionRegistrations: selected
      .filter((row) => row.recordKind === 'dependency-injection')
      .map((row) => JSON.parse(row.payloadJson)),
    frontendFeatures: selectionMode === 'changed-paths' ? [] : frontendSelected.filter((row) => row.recordKind === 'feature').map((row) => JSON.parse(row.payloadJson)),
    frontendFeatureCatalog: includeFrontendFeatures
      ? frontendSelected.filter((row) => row.recordKind === 'feature').map((row) => {
        const feature = JSON.parse(row.payloadJson);
        return { name: feature.name, root: feature.root };
      })
      : [],
    frontendSymbols: frontendSelected.filter((row) => row.recordKind === 'symbol').map((row) => JSON.parse(row.payloadJson)),
    frontendRoutes: frontendSelected.filter((row) => row.recordKind === 'route').map((row) => JSON.parse(row.payloadJson)),
    frontendLocalization: frontendSelected.filter((row) => row.recordKind === 'localization').map((row) => JSON.parse(row.payloadJson)),
    ...verifiedSources,
    scannedRecords,
    returnedRecords: selected.length + frontendSelected.length,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function contextDocumentPaths(paths) {
  return paths.filter((path) =>
    /(^|\/)AGENTS\.md$/i.test(path)
    || /^\.llm-wiki\/.+\.md$/i.test(path)
    || /^docs\/.+\.md$/i.test(path));
}

async function readContextDocumentation() {
  // Always hash the actual Markdown, including dirty files with unchanged timestamps.
  // Reuse the bounded reader so completion order cannot affect ranking.
  const { candidates } = await collectGraphInputs({
    repositoryRoot, paths: contextDocumentPaths(repositoryPaths()), force: true,
    previousFiles: new Map(), dirtyPaths: new Set(),
  });
  return candidates;
}

// Only implicit refreshes may join another writer's committed build.
// The caller still reads SQLite with a new snapshot.
function currentGraphForWaiter(database, databasePath, current) {
  const sidecar = graphDependencyFingerprintPath(databasePath);
  const read = database.prepare('SELECT value FROM metadata WHERE key = ?');
  const publication = read.get('published_graph_dependency_fingerprint')?.value;
  if (!publication || !existsSync(sidecar) || readFileSync(sidecar, 'utf8').trim() !== publication) return null;
  const fingerprint = read.get('change_set_fingerprint')?.value;
  if (!fingerprint || read.get('parser_version')?.value !== parserVersion ||
      read.get('context_search_schema_version')?.value !== contextSearchSchemaVersion ||
      read.get('typescript_projection_complete')?.value !== 'true' ||
      !read.get('context_search_fingerprint')?.value) return null;
  if (current.fingerprint !== fingerprint || current.head !== read.get('change_set_git_head')?.value) return null;
  const search = contextRowRange(database);
  if (!hasDenseContextProjection(database, search, Number(read.get('context_search_document_count')?.value))) return null;
  return { action: 'build', reusedCurrent: true, graphDependencyFingerprint: publication,
    changeSetFingerprint: fingerprint, changeSetGitHead: current.head };
}

async function readCommittedPublication() {
  const started = performance.now();
  const snapshot = await changeSetSnapshot();
  recordGraphPhase('sourceSnapshot', started);
  let reader;
  try {
    reader = new DatabaseSync(databasePath, { readOnly: true });
    reader.exec('BEGIN');
    return currentGraphForWaiter(reader, databasePath, snapshot);
  } catch {
    // Missing, damaged or incompatible databases require the locked writer.
    return null;
  } finally {
    reader?.close();
  }
}

function previousFiles(database) {
  const previous = database.prepare('SELECT id, path, size, mtime_ms, content_hash FROM files');
  previous.setReturnArrays?.(true);
  const existing = new Map();
  for (const row of previous.all()) {
    if (Array.isArray(row)) {
      const [id, path, size, mtime_ms, content_hash] = row;
      existing.set(path, { id, size, mtime_ms, content_hash });
    } else existing.set(row.path, row);
  }
  return existing;
}

function requireSameSnapshot(start, end) {
  if (end.fingerprint !== start.fingerprint) {
    throw Object.assign(new Error('WIKI_SNAPSHOT_CHANGED: Worktree changed while the code graph was being refreshed. Retry after edits settle.'),
      { code: 'WIKI_SNAPSHOT_CHANGED', fingerprint: end.fingerprint });
  }
}

// Preserve file ids on small edits. Deleting a file cascades through all
// four projections and dirties their reverse indexes even for a comment.
function incrementalSourceWriter(database, { insertSymbol, insertToken, insertReference, insertEdge }) {
  const update = database.prepare('UPDATE files SET language=?, size=?, mtime_ms=?, content_hash=? WHERE id=?');
  const symbols = database.prepare('SELECT kind, name, line, symbol_id FROM symbols WHERE file_id=? ORDER BY id');
  const deleteSymbols = database.prepare('DELETE FROM symbols WHERE file_id=?');
  const tokens = database.prepare('SELECT token FROM file_tokens WHERE file_id=?');
  const deleteToken = database.prepare('DELETE FROM file_tokens WHERE file_id=? AND token=?');
  const references = database.prepare('SELECT target_path FROM project_references WHERE file_id=?');
  const deleteReference = database.prepare('DELETE FROM project_references WHERE file_id=? AND target_path=?');
  const edges = database.prepare('SELECT kind, target, line, evidence, confidence, target_id FROM typed_edges WHERE file_id=?');
  const deleteEdge = database.prepare('DELETE FROM typed_edges WHERE file_id=? AND kind=? AND target=? AND line=?');
  function replaceSet(id, previous, values, remove, insert) {
    const pending = new Set(values);
    for (const value of previous) if (!pending.delete(value)) remove.run(id, value);
    for (const value of pending) insert.run(id, value);
  }
  const key = edge => JSON.stringify([edge.kind, edge.target, edge.line]);
  return (id, stat, hash, extracted) => {
    update.run(extracted.language, stat.size, stat.mtimeMs, hash, id);
    // Symbols are an ordered multiset. Preserve duplicates and nullable ids.
    const current = symbols.all(id);
    if (current.length !== extracted.symbols.length || current.some((row, i) => {
      const next = extracted.symbols[i];
      return row.kind !== next.kind || row.name !== next.name || row.line !== next.line ||
        row.symbol_id !== (next.symbolId ?? null);
    })) {
      deleteSymbols.run(id);
      for (const s of extracted.symbols) insertSymbol.run(id, s.kind, s.name, s.line, s.symbolId ?? null);
    }
    replaceSet(id, tokens.all(id).map(row => row.token), extracted.tokens, deleteToken, insertToken);
    replaceSet(id, references.all(id).map(row => row.target_path), extracted.projectReferences, deleteReference, insertReference);
    const pending = new Map();
    for (const edge of extracted.edges) {
      const k = key(edge);
      if (!pending.has(k)) pending.set(k, edge); // Match INSERT OR IGNORE on duplicate locations.
    }
    for (const row of edges.all(id)) {
      const k = key(row);
      const next = pending.get(k);
      if (next && next.evidence === row.evidence && next.confidence === row.confidence &&
          (next.targetId ?? null) === row.target_id) pending.delete(k);
      else deleteEdge.run(id, row.kind, row.target, row.line);
    }
    for (const e of pending.values()) insertEdge.run(id, e.kind, e.target, e.line, e.evidence, e.confidence, e.targetId ?? null);
  };
}

async function build(database, force = false, skipTypeScript = false, reuseCurrent = false, settledSnapshot) {
  const started = performance.now();
  const storedParserVersion = database.prepare("SELECT value FROM metadata WHERE key='parser_version'").get()?.value;
  if (storedParserVersion !== parserVersion) force = true;
  const idleCheckpoint = reuseCurrent && !force && !skipTypeScript &&
    databasePath === defaultDatabasePath && process.env.FOODDIARY_MCP_IDLE_CHECKPOINT === '1';
  // A regenerated contract catalogue can dirty over 90 MiB in one refresh.
  // Keep those pages in the hosted writer's on-demand cache until COMMIT.
  // CLI, recovery and full builds retain their smaller connection-local cap.
  const maxCacheKiB = idleCheckpoint ? 196608 : 65536;
  const writeCacheKiB = Number(options['write-cache-kib'] ?? maxCacheKiB);
  if (!Number.isInteger(writeCacheKiB) || writeCacheKiB < 2048 || writeCacheKiB > maxCacheKiB) {
    throw new Error(`Graph write cache must be an integer from 2048 to ${maxCacheKiB} KiB.`);
  }
  database.exec(`PRAGMA cache_size = -${writeCacheKiB}`);
  // Let SQLite map up to 512 MiB of the local graph for read-heavy scans,
  // including ownership validation. This is separate from the page cache.
  database.exec('PRAGMA mmap_size = 536870912');
  // A retry after rollback must include paths added or moved since the first inventory.
  repositoryPathsCache = undefined;
  const early = inventoryThreads(database.prepare('SELECT COUNT(*) count FROM files').get().count, force) > 0;
  const list = () => readGit(['-C', repositoryRoot, 'ls-files', '-z', '--cached']);
  const mayReuse = reuseCurrent && !force;
  const [startingChangeSet, speculative, prefetchedFiles] = await joinGraphTasks(
    () => settledSnapshot ?? changeSetSnapshot(),
    () => early ? prefetchTrackedPaths(repositoryRoot, list) : undefined,
    () => mayReuse ? undefined : previousFiles(database));
  recordGraphPhase('sourceSnapshot', started);
  if (mayReuse) {
    const current = currentGraphForWaiter(database, databasePath, startingChangeSet);
    if (current) return current;
  }
  // A long-lived MCP reader keeps the WAL open between lookups. Publish
  // durable commits now, then let the host checkpoint outside the lookup.
  // SQLite still checkpoints on last close and at ~256 MiB (4 KiB pages)
  // if the host exits, the worker fails or writes outrun it.
  if (idleCheckpoint) database.exec('PRAGMA synchronous = FULL; PRAGMA wal_autocheckpoint = 65536');
  if (graphProfileDirectory) {
    // File length is a high-water mark. SQLite may reuse existing WAL frames.
    writerProfile = { idleCheckpoint, writeCacheKiB,
      walFileBytesBefore: statSync(databasePath + '-wal', { throwIfNoEntry: false })?.size ?? 0 };
  }
  let phaseStarted = performance.now();
  const existing = prefetchedFiles ?? previousFiles(database);
  // Only the tracked block can be prefetched. Untracked paths and generated
  // input contents must reflect the completed worktree snapshot.
  const cached = speculative?.();
  const [listed, captured] = cached === undefined
    ? await joinGraphTasks(list, () => captureIndexSources(repositoryRoot))
    : [cached];
  repositoryPathsCache = startingChangeSet.untrackedPaths.concat(parseRepositoryPaths(listed));
  recordGraphPhase('inventoryAndIndexInputs', phaseStarted);
  phaseStarted = performance.now();
  const deleteFile = database.prepare('DELETE FROM files WHERE id = ?');
  const insertFile = database.prepare('INSERT INTO files(path, language, size, mtime_ms, content_hash) VALUES (?, ?, ?, ?, ?)');
  const insertSymbol = database.prepare('INSERT INTO symbols(file_id, kind, name, line, symbol_id) VALUES (?, ?, ?, ?, ?)');
  const insertToken = database.prepare('INSERT OR IGNORE INTO file_tokens(file_id, token) VALUES (?, ?)');
  const insertReference = database.prepare('INSERT OR IGNORE INTO project_references(file_id, target_path) VALUES (?, ?)');
  const insertEdge = database.prepare('INSERT OR IGNORE INTO typed_edges(file_id, kind, target, line, evidence, confidence, target_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
  let updated = 0;
  let removed = 0;
  let queryCategoriesRefreshed = 0;
  let compiledIndexes;
  let contextSearch;
  let summary;
  const dirtyPaths = new Set(startingChangeSet.changedPaths);
  const paths = gitPaths();
  const statThreads = inventoryThreads(paths.length, force);
  // Never read worktree contents before the initial snapshot.
  const [inventory, indexSources, prefetched] = await joinGraphTasks(
    () => collectGraphInputs({
      repositoryRoot, paths, previousFiles: existing, dirtyPaths, force, statThreads,
      skipRead: path => skipTypeScript && languageOf(path) === 'typescript',
    }),
    () => captured ?? captureIndexSources(repositoryRoot),
    () => {
      if (!statThreads) return;
      const started = performance.now();
      const catalog = prefetchContextCatalog(database, readContextCatalog);
      recordGraphPhase('catalogPrefetch', started);
      return catalog;
    });
  const { knownPaths, candidates, scanned, unchanged, verifiedDirtyFiles } = inventory;
  const typescriptCandidates = candidates.filter((item) => !item.metadataOnly && languageOf(item.path) === 'typescript');
  recordGraphPhase('sourceInventory', phaseStarted);
  phaseStarted = performance.now();
  if (!skipTypeScript && typescriptCandidates.length > 0) assertTypeScriptCompilerAvailable();
  const csharpCandidates = candidates.filter(item => !item.metadataOnly && languageOf(item.path) === 'csharp');
  const bulk = csharpCandidates.length > 500 || typescriptCandidates.length > 500;
  const overlap = statThreads > 0 && !bulk;
  // The first build has no previous inventory, so statThreads is zero.
  // Keep CI, smoke workers, snapshots and small machines on the serial path.
  const bulkWorkers = bulk ? inventoryThreads(paths.length, false) : 0;
  const beforeBulkWrite = bulkWorkers >= 4 ? async () => {
    const started = performance.now();
    const current = await changeSetSnapshot();
    recordGraphPhase('preWriteSnapshot', started);
    requireSameSnapshot(startingChangeSet, current);
  } : undefined;
  const readTypeScript = async inputSent => {
    const started = performance.now();
    try { return skipTypeScript ? new Map() : await extractTypeScript(typescriptCandidates, inputSent, bulkWorkers >= 8); }
    finally { recordGraphPhase('typescriptExtraction', started); }
  };
  let writing = false;
  const stageCatalogs = () => {
    database.exec('BEGIN IMMEDIATE');
    writing = true;
    const started = performance.now();
    queryCategoriesRefreshed = refreshQueryLayer(database, indexSources);
    recordGraphPhase('queryProjections', started);
    const compiledStarted = performance.now();
    compiledIndexes = refreshCompiledIndexes(database, indexSources);
    recordGraphPhase('compiledIndexes', compiledStarted);
  };
  try {
    const [docs, roslynResults, typescriptResults] = await prepareGraphProjections({
      documentation: () => readContextDocumentation().finally(() => recordGraphPhase('contextDocumentation', phaseStarted)),
      csharp: sent => extractCSharp(database, csharpCandidates, sent).finally(() => recordGraphPhase('csharpExtraction', phaseStarted)),
      typescript: readTypeScript, stageCatalogs, overlap, beforeBulkWrite,
    });
    phaseStarted = performance.now();
    const updateSource = !force && candidates.length <= 64 && candidates.some(item => item.prior && !item.metadataOnly)
      ? incrementalSourceWriter(database, { insertSymbol, insertToken, insertReference, insertEdge }) : undefined;
    const sourceStart = writerProfile && database.prepare('SELECT total_changes() AS n').get().n;
    for (const [path, row] of existing) {
      if (!knownPaths.has(path)) {
        deleteFile.run(row.id);
        removed += 1;
      }
    }
    for (const candidate of candidates) {
      const { path, stat, prior, text, contentHash, metadataOnly } = candidate;
      if (metadataOnly) {
        database.prepare('UPDATE files SET size = ?, mtime_ms = ? WHERE id = ?').run(stat.size, stat.mtimeMs, prior.id);
        continue;
      }
      const extracted = roslynResults.get(path) ?? typescriptResults.get(path) ?? extract(path, text);
      if (prior && updateSource) {
        updateSource(prior.id, stat, contentHash, extracted);
        updated += 1;
        continue;
      }
      if (prior) deleteFile.run(prior.id);
      const fileId = Number(insertFile.run(path, extracted.language, stat.size, stat.mtimeMs, contentHash).lastInsertRowid);
      for (const symbol of extracted.symbols) insertSymbol.run(fileId, symbol.kind, symbol.name, symbol.line, symbol.symbolId ?? null);
      for (const token of extracted.tokens) insertToken.run(fileId, token);
      for (const reference of extracted.projectReferences) insertReference.run(fileId, reference);
      for (const edge of extracted.edges) insertEdge.run(fileId, edge.kind, edge.target, edge.line, edge.evidence, edge.confidence, edge.targetId ?? null);
      updated += 1;
    }
    if (writerProfile) writerProfile.sourceRowsChanged = database.prepare('SELECT total_changes() AS n').get().n - sourceStart;
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)').run('parser_version', parserVersion);
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)').run('updated_at_utc', new Date().toISOString());
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)').run('typescript_projection_complete', skipTypeScript ? 'false' : 'true');
    recordGraphPhase('sourceRows', phaseStarted);
    phaseStarted = performance.now();
    const projects = discoverProjectOwnership(repositoryPaths());
    contextSearch = refreshContextSearch(database, { repositoryRoot, contextSearchSchemaVersion, parserVersion,
      documentation: docs, catalogChanged: queryCategoriesRefreshed > 0, prefetched, ownershipProjects: projects });
    // A waiter cannot derive the expected length from a potentially truncated
    // set of mirrors. Publish it in the same transaction, including on repair.
    database.prepare(`INSERT INTO metadata(key, value) VALUES ('context_search_document_count', ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value <> excluded.value`)
      .run(String(contextSearch.documents));
    recordGraphPhase('contextSearch', phaseStarted);
    phaseStarted = performance.now();
    summary = {
      files: knownPaths.size,
      compiledIndexes,
      contextSearch,
      changeSetFingerprint: startingChangeSet.fingerprint,
      changeSetGitHead: startingChangeSet.head,
    };
    const dependencies = graphDependencyInputs(summary);
    recordGraphPhase('buildSummary', phaseStarted);
    phaseStarted = performance.now();
    // Hash all source dependencies first. Only SQLite reads and repairs
    // overlap the final Git scan. A mismatch rolls back the entire build.
    const [completedChangeSet, checkedOwnership] = await joinGraphTasks(
      () => changeSetSnapshot().finally(() => recordGraphPhase('finalSourceSnapshot', phaseStarted)),
      () => {
        const started = performance.now();
        const counts = {
          symbols: database.prepare('SELECT COUNT(*) count FROM symbols').get().count,
          tokens: database.prepare('SELECT COUNT(*) count FROM file_tokens').get().count,
          typedEdges: database.prepare('SELECT COUNT(*) count FROM typed_edges').get().count,
        };
        Object.assign(dependencies, counts);
        Object.assign(summary, counts);
        recordGraphPhase('buildSummary', started);
        const ownershipStarted = performance.now();
        const checked = inspectProjectionOwnership(database, projects, true);
        recordGraphPhase('ownershipValidation', ownershipStarted);
        return checked;
      });
    summary.ownership = checkedOwnership;
    phaseStarted = performance.now();
    requireSameSnapshot(startingChangeSet, completedChangeSet);
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
      .run('change_set_fingerprint', completedChangeSet.fingerprint);
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
      .run('change_set_git_head', completedChangeSet.head);
    // Commit the expected sidecar value with its snapshot. A waiter compares
    // both copies, including after a failed or interrupted post-commit write.
    summary.graphDependencyFingerprint = sha256(JSON.stringify({
      ...dependencies, ownershipFingerprint: checkedOwnership?.fingerprint ?? null,
    }));
    database.prepare('INSERT OR REPLACE INTO metadata(key, value) VALUES (?, ?)')
      .run('published_graph_dependency_fingerprint', summary.graphDependencyFingerprint);
    recordGraphPhase('publicationMetadata', phaseStarted);
    phaseStarted = performance.now();
    database.exec('COMMIT');
    recordGraphPhase('transactionCommit', phaseStarted);
  } catch (error) {
    if (!writing) throw error;
    try {
      database.exec('ROLLBACK');
    } catch (rollbackError) {
      error.rollbackError = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
    }
    throw error;
  }
  return {
    action: 'build',
    databasePath: database.filename ?? defaultDatabasePath,
    ...summary,
    scanned,
    verifiedDirtyFiles,
    updated,
    unchanged,
    removed,
    queryCategoriesRefreshed,
    ...(idleCheckpoint && statSync(databasePath + '-wal', { throwIfNoEntry: false })?.size >= 4096000
      ? { checkpointRequested: true } : {}),
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function buildPlan(database, force = false) {
  const storedParserVersion = database.prepare("SELECT value FROM metadata WHERE key='parser_version'").get()?.value;
  const parserChanged = storedParserVersion !== parserVersion;
  const knownPaths = new Set(gitPaths().filter((path) => existsSync(resolve(repositoryRoot, path))));
  const existing = new Map(database.prepare('SELECT path, size, mtime_ms FROM files').all().map((item) => [item.path, item]));
  let candidateFiles = 0;
  for (const path of knownPaths) {
    const prior = existing.get(path);
    const stat = statSync(resolve(repositoryRoot, path));
    if (force || parserChanged || !prior || prior.size !== stat.size || Math.abs(prior.mtime_ms - stat.mtimeMs) >= 0.001) candidateFiles += 1;
  }
  const removedFiles = [...existing.keys()].filter((path) => !knownPaths.has(path)).length;
  const reason = force
    ? 'forced rebuild'
    : parserChanged
      ? `parser version changed (${storedParserVersion ?? 'missing'} -> ${parserVersion})`
      : existing.size === 0
        ? 'code graph database is empty'
        : candidateFiles > 0 || removedFiles > 0
          ? `${candidateFiles} changed/new and ${removedFiles} removed graph input(s)`
          : 'cache valid; metadata refresh only';
  return {
    action: 'build-plan',
    databasePath: database.filename ?? defaultDatabasePath,
    cacheMiss: force || parserChanged || existing.size === 0 || candidateFiles > 0 || removedFiles > 0,
    reason,
    candidateFiles,
    removedFiles,
    totalFiles: knownPaths.size,
    estimatedSeconds: Math.max(2, Math.round((candidateFiles * 0.12 + (parserChanged ? 20 : 0)) * 10) / 10),
  };
}

function queryDocuments(database, category, query, limit, recordKind = '', pathPrefix = '', excludePathPrefix = '', onlyUnreferenced = false) {
  if (category === 'tests') {
    const terms = `%${query}%`;
    const rows = database.prepare(`
      SELECT DISTINCT f.path, e.kind, e.target, e.confidence
      FROM typed_edges e JOIN files f ON f.id=e.file_id
      WHERE e.kind='test-ownership' AND (?='' OR f.path LIKE ? COLLATE NOCASE OR e.target LIKE ? COLLATE NOCASE)
      ORDER BY f.path LIMIT ?
    `).all(query, terms, terms, limit);
    return { category, query, records: rows };
  }
  const term = `%${query}%`;
  const includedPath = `${String(pathPrefix ?? '').replaceAll('\\', '/')}%`;
  const excludedPath = `${String(excludePathPrefix ?? '').replaceAll('\\', '/')}%`;
  const rows = database.prepare(`
    SELECT category, record_key recordKey, path, source_path sourcePath, payload_json payloadJson
    FROM query_documents
    WHERE category=?
      AND (?='' OR record_kind = ?)
      AND (?='' OR record_key LIKE ? COLLATE NOCASE OR path LIKE ? COLLATE NOCASE OR payload_json LIKE ? COLLATE NOCASE)
      AND (?='' OR path LIKE ? COLLATE NOCASE)
      AND (?='' OR path NOT LIKE ? COLLATE NOCASE)
      AND (?=0 OR COALESCE(json_extract(payload_json, '$.testReferenceCount'), 0) = 0)
    ORDER BY source_ordinal LIMIT ?
  `).all(
    category,
    recordKind, recordKind,
    query, term, term, term,
    pathPrefix, includedPath,
    excludePathPrefix, excludedPath,
    onlyUnreferenced ? 1 : 0,
    limit,
  ).map((row) => ({ ...row, payload: JSON.parse(row.payloadJson) }));
  for (const row of rows) delete row.payloadJson;
  return { category, query, records: rows };
}

function backendContractContext(database, view, query, limit) {
  const started = performance.now();
  const sourcePath = '.llm-wiki/generated/backend-contract-index.json';
  const projectedHash = database.prepare("SELECT value FROM metadata WHERE key = 'query_source:contracts'").get()?.value;
  if (!projectedHash) {
    return { ready: false, unavailableReason: 'backend-contract-projection-missing', durationMs: Math.round((performance.now() - started) * 100) / 100 };
  }
  const currentHash = normalizedTextHash(readFileSync(resolve(repositoryRoot, sourcePath), 'utf8'));
  if (projectedHash !== currentHash) {
    return {
      ready: false,
      unavailableReason: 'backend-contract-projection-stale',
      sourceHashes: { projected: projectedHash, current: currentHash },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const supportedViews = new Set(['all', 'contracts', 'consumers', 'production', 'tests', 'ambiguous', 'unconsumed']);
  if (!supportedViews.has(view)) throw new Error(`Unsupported backend-contract view: ${view}`);
  const selectPayloads = (recordKind, predicate = '') => database.prepare(`
    SELECT payload_json payloadJson
    FROM query_documents q
    WHERE category = 'contracts' AND record_kind = ?
      AND (? = '' OR instr(lower(payload_json), lower(?)) > 0)
      ${predicate}
    ORDER BY source_ordinal
    LIMIT ?
  `).all(recordKind, query, query, limit).map((row) => JSON.parse(row.payloadJson));
  const groups = {};
  if (view === 'all' || view === 'contracts') groups.contracts = selectPayloads('contract');
  if (view === 'all' || view === 'consumers') groups.consumers = selectPayloads('consumer');
  if (view === 'production') groups.productionConsumers = selectPayloads('consumer', "AND COALESCE(json_extract(payload_json, '$.isTest'), 0) = 0");
  if (view === 'tests') groups.testConsumers = selectPayloads('consumer', "AND COALESCE(json_extract(payload_json, '$.isTest'), 0) = 1");
  if (view === 'ambiguous') groups.ambiguousContracts = selectPayloads('contract', "AND COALESCE(json_extract(payload_json, '$.ambiguous'), 0) = 1");
  if (view === 'unconsumed') groups.unconsumedContracts = selectPayloads('contract', `
    AND json_extract(q.payload_json, '$.name') COLLATE NOCASE NOT IN (
      SELECT DISTINCT json_extract(consumer.payload_json, '$.contract') COLLATE NOCASE
      FROM query_documents consumer
      WHERE consumer.category = 'contracts' AND consumer.record_kind = 'consumer'
        AND json_extract(consumer.payload_json, '$.contract') IS NOT NULL
    )
  `);
  return {
    ready: true,
    source: 'sqlite-query-documents',
    view,
    groups,
    sourceHash: projectedHash,
    scannedRecords: database.prepare("SELECT COUNT(*) count FROM query_documents WHERE category = 'contracts'").get().count,
    returnedRecords: Object.values(groups).reduce((count, records) => count + records.length, 0),
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function frontendContractContext(database, view, query, limit) {
  const started = performance.now();
  const sourcePath = '.llm-wiki/generated/frontend-contract-index.json';
  const projectedHash = database.prepare("SELECT value FROM metadata WHERE key = 'query_source:frontend-contracts'").get()?.value;
  if (!projectedHash) {
    return { ready: false, unavailableReason: 'frontend-contract-projection-missing', durationMs: Math.round((performance.now() - started) * 100) / 100 };
  }
  const currentHash = normalizedTextHash(readFileSync(resolve(repositoryRoot, sourcePath), 'utf8'));
  if (projectedHash !== currentHash) {
    return {
      ready: false,
      unavailableReason: 'frontend-contract-projection-stale',
      sourceHashes: { projected: projectedHash, current: currentHash },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  const supportedViews = new Set(['all', 'components', 'consumers', 'api', 'translations', 'spec-gaps']);
  if (!supportedViews.has(view)) throw new Error(`Unsupported frontend-contract view: ${view}`);
  const selectPayloads = (recordKind, predicate = '') => database.prepare(`
    SELECT payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = ?
      AND (? = '' OR instr(lower(payload_json), lower(?)) > 0)
      ${predicate}
    ORDER BY source_ordinal
    LIMIT ?
  `).all(recordKind, query, query, limit).map((row) => JSON.parse(row.payloadJson));
  const groups = {};
  if (view === 'all' || view === 'components') groups.components = selectPayloads('component');
  if (view === 'spec-gaps') groups.specGaps = selectPayloads('component', "AND json_extract(payload_json, '$.specPath') IS NULL");
  if (view === 'all' || view === 'consumers') groups.consumers = selectPayloads('consumer');
  if (view === 'all' || view === 'api') groups.apiCalls = selectPayloads('api-call');
  if (view === 'all' || view === 'translations') groups.translations = selectPayloads('translation');
  return {
    ready: true,
    source: 'sqlite-query-documents',
    view,
    groups,
    sourceHash: projectedHash,
    scannedRecords: database.prepare("SELECT COUNT(*) count FROM query_documents WHERE category = 'frontend-contracts'").get().count,
    returnedRecords: Object.values(groups).reduce((count, records) => count + records.length, 0),
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function taskBriefImpactContext(database, changedPaths, { frontendOnly = false } = {}) {
  const started = performance.now();
  const sources = [
    ['quality', 'risks', '.llm-wiki/generated/quality-index.json'],
    ['runtime', 'runtime', '.llm-wiki/generated/runtime-topology.json'],
    ['sensitiveData', 'sensitive', '.llm-wiki/generated/sensitive-data-index.json'],
    ['frontendContract', 'frontend-contracts', '.llm-wiki/generated/frontend-contract-index.json'],
    ['domainData', 'domain', '.llm-wiki/generated/domain-data-index.json'],
    ['backendContract', 'contracts', '.llm-wiki/generated/backend-contract-index.json'],
    ['architectureHealth', 'architecture-health', '.llm-wiki/generated/architecture-health-index.json'],
  ];
  const sourceHashes = {};
  let sourceBytesVerified = 0;
  for (const [name, category, sourcePath] of sources) {
    if (frontendOnly && name !== 'frontendContract') continue;
    const projectedHash = database.prepare("SELECT value FROM metadata WHERE key = ?").get(`query_source:${category}`)?.value;
    if (!projectedHash) {
      return {
        ready: false,
        unavailableReason: `task-brief-impact-${category}-projection-missing`,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
      };
    }
    const { hash: currentHash, length } = indexSourceFingerprint(sourcePath);
    sourceBytesVerified += length;
    if (projectedHash !== currentHash) {
      return {
        ready: false,
        unavailableReason: `task-brief-impact-${category}-projection-stale`,
        sourceHashes: { [name]: { projected: projectedHash, current: currentHash } },
        durationMs: Math.round((performance.now() - started) * 100) / 100,
      };
    }
    sourceHashes[name] = projectedHash;
  }

  const paths = [...new Set((changedPaths ?? []).map((path) => String(path).replaceAll('\\', '/')).filter(Boolean))]
    .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()) || left.localeCompare(right));
  const pathPlaceholders = paths.map(() => '?').join(', ');
  let sourceBytesMaterialized = 0;
  const parseRows = (rows) => rows.map((row) => {
    sourceBytesMaterialized += Buffer.byteLength(row.payloadJson, 'utf8');
    return JSON.parse(row.payloadJson);
  });
  const selectAll = (category, recordKind) => parseRows(database.prepare(`
    SELECT payload_json payloadJson
    FROM query_documents
    WHERE category = ? AND record_kind = ?
    ORDER BY source_ordinal
  `).all(category, recordKind));
  const selectByPaths = (category, recordKind, expressions = ['q.path']) => {
    if (paths.length === 0) return [];
    const predicates = expressions.map((expression) => `${expression} COLLATE NOCASE IN (${pathPlaceholders})`);
    const parameters = expressions.flatMap(() => paths);
    return parseRows(database.prepare(`
      SELECT q.payload_json payloadJson
      FROM query_documents q
      WHERE q.category = ? AND q.record_kind = ? AND (${predicates.join(' OR ')})
      ORDER BY q.source_ordinal
    `).all(category, recordKind, ...parameters));
  };

  const changedFrontendComponents = selectByPaths('frontend-contracts', 'component', ['q.path', "json_extract(q.payload_json, '$.templatePath')"]);
  const frontendComponentNames = [...new Set(changedFrontendComponents.map(item => item.class).filter(Boolean))];
  const frontendConsumersByKey = new Map();
  if (!frontendOnly || frontendComponentNames.length > 0) {
    for (const item of selectByPaths('frontend-contracts', 'consumer', ["json_extract(q.payload_json, '$.componentPath')", 'q.path'])) {
      frontendConsumersByKey.set(`${item.component}\0${item.consumerPath}`, item);
    }
  }
  if (frontendComponentNames.length > 0) {
    const placeholders = frontendComponentNames.map(() => '?').join(',');
    for (const item of parseRows(database.prepare(`
      SELECT payload_json payloadJson FROM query_documents WHERE category='frontend-contracts' AND record_kind='consumer'
        AND json_extract(payload_json,'$.component') COLLATE NOCASE IN (${placeholders}) ORDER BY source_ordinal
    `).all(...frontendComponentNames))) frontendConsumersByKey.set(`${item.component}\0${item.consumerPath}`, item);
  }
  if (frontendOnly) {
    return {
      ready: true, sourceHashes, sourceBytesVerified,
      groups: { frontendContract: { components: changedFrontendComponents, consumerEdges: [...frontendConsumersByKey.values()] } },
    };
  }

  const changedBackendContracts = (() => {
    if (paths.length === 0) return [];
    return parseRows(database.prepare(`
      SELECT q.payload_json payloadJson
      FROM query_documents q
      WHERE q.category = 'contracts' AND q.record_kind = 'contract'
        AND EXISTS (
          SELECT 1 FROM json_each(q.payload_json, '$.definitionPaths') definition
          WHERE definition.value COLLATE NOCASE IN (${pathPlaceholders})
        )
      ORDER BY q.source_ordinal
    `).all(...paths));
  })();
  const changedBackendContractNames = [...new Set(changedBackendContracts.map((item) => String(item.name ?? '')).filter(Boolean))];
  const changedBackendConsumers = changedBackendContractNames.length === 0 ? [] : (() => {
    const placeholders = changedBackendContractNames.map(() => '?').join(', ');
    return parseRows(database.prepare(`
      SELECT payload_json payloadJson
      FROM query_documents
      WHERE category = 'contracts' AND record_kind = 'consumer'
        AND json_extract(payload_json, '$.contract') COLLATE NOCASE IN (${placeholders})
      ORDER BY source_ordinal
    `).all(...changedBackendContractNames));
  })();

  const groups = {
    quality: {
      files: selectByPaths('risks', 'file').map(({ recordKind, ...item }) => item),
      criticalSymbols: selectByPaths('risks', 'criticalSymbol').map(({ recordKind, ...item }) => item),
    },
    runtime: {
      composeServices: selectByPaths('runtime', 'composeService'),
      hostedServices: selectByPaths('runtime', 'hostedService'),
      httpClients: selectByPaths('runtime', 'httpClient'),
      webhooks: selectByPaths('runtime', 'webhook'),
      recurringJobRegistrations: selectByPaths('runtime', 'recurringJob'),
      networkPolicies: selectByPaths('runtime', 'networkPolicy'),
    },
    sensitiveData: {
      fields: selectByPaths('sensitive', 'field'),
      boundaryFiles: selectByPaths('sensitive', 'boundary'),
      potentialLogging: selectByPaths('sensitive', 'potentialLogging'),
      externalTransfers: selectByPaths('sensitive', 'externalTransfer'),
    },
    frontendContract: {
      components: changedFrontendComponents,
      apiCalls: selectByPaths('frontend-contracts', 'api-call'),
      translationUsage: selectByPaths('frontend-contracts', 'translation'),
      consumerEdges: [...frontendConsumersByKey.values()],
    },
    domainData: {
      domainTypes: selectByPaths('domain', 'domainType'),
      invariants: selectByPaths('domain', 'invariant'),
      persistenceMappings: selectByPaths('domain', 'persistenceMapping'),
    },
    backendContract: {
      contracts: changedBackendContracts,
      consumerEdges: changedBackendConsumers,
    },
    architectureHealth: {
      projectDependencyViolations: selectAll('architecture-health', 'dependencyViolation'),
      untrackedProductionProjects: selectAll('architecture-health', 'untrackedProject'),
      moduleCycleNodes: selectAll('architecture-health', 'moduleCycle'),
      selectorUnreferencedComponents: selectByPaths('architecture-health', 'selectorUnreferenced', ['q.path', "json_extract(q.payload_json, '$.templatePath')"]),
      componentsWithoutDirectSpecs: selectByPaths('architecture-health', 'componentWithoutSpec'),
      criticalSymbolsWithoutTestReferences: selectByPaths('architecture-health', 'criticalSymbolWithoutTest'),
      explicitDebtMarkers: selectByPaths('architecture-health', 'debtMarker'),
    },
  };
  const returnedRecords = Object.values(groups).reduce((total, group) => total
    + Object.values(group).reduce((count, records) => count + records.length, 0), 0);
  const categories = sources.map(([, category]) => category);
  const categoryPlaceholders = categories.map(() => '?').join(', ');
  return {
    ready: true,
    source: 'sqlite-task-brief-impact',
    selectionMode: 'exact-changed-paths',
    changedPaths: paths,
    groups,
    sourceHashes,
    scannedRecords: database.prepare(`SELECT COUNT(*) count FROM query_documents WHERE category IN (${categoryPlaceholders})`).get(...categories).count,
    candidateRecords: returnedRecords,
    returnedRecords,
    sourceBytesVerified,
    sourceBytesMaterialized,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function sensitiveDataContext(database, view, queryTerms, scopePaths, filterRequested, limit) {
  const started = performance.now();
  const sourcePath = '.llm-wiki/generated/sensitive-data-index.json';
  const projectedHash = database.prepare("SELECT value FROM metadata WHERE key = 'query_source:sensitive'").get()?.value;
  if (!projectedHash) {
    return { ready: false, unavailableReason: 'sensitive-data-projection-missing', durationMs: Math.round((performance.now() - started) * 100) / 100 };
  }
  const sourceText = readFileSync(resolve(repositoryRoot, sourcePath), 'utf8');
  const currentHash = normalizedTextHash(sourceText);
  if (projectedHash !== currentHash) {
    return {
      ready: false,
      unavailableReason: 'sensitive-data-projection-stale',
      sourceHashes: { projected: projectedHash, current: currentHash },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const normalizedView = ['all', 'credential', 'identity', 'health', 'financial', 'privateContent', 'logging', 'boundaries', 'external'].includes(view) ? view : 'all';
  const predicates = [];
  const parameters = [];
  if (normalizedView === 'logging') {
    predicates.push("record_kind = 'potentialLogging'");
  } else if (normalizedView === 'boundaries') {
    predicates.push("record_kind = 'boundary'");
  } else if (normalizedView === 'external') {
    predicates.push("record_kind = 'externalTransfer'");
  } else if (normalizedView === 'all') {
    predicates.push("record_kind IN ('field', 'externalTransfer')");
  } else {
    predicates.push("record_kind = 'field'");
    predicates.push("json_extract(payload_json, '$.category') = ?");
    parameters.push(normalizedView);
  }
  const rows = database.prepare(`
    SELECT payload_json payloadJson
    FROM query_documents
    WHERE category = 'sensitive' AND ${predicates.join(' AND ')}
    ORDER BY source_ordinal
  `).all(...parameters);
  const terms = [...new Set((queryTerms ?? []).map((term) => String(term).toLowerCase()).filter(Boolean))];
  const paths = [...new Set((scopePaths ?? []).map((path) => String(path).replaceAll('\\', '/')).filter(Boolean))]
    .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()) || left.localeCompare(right));
  const matches = [];
  for (const row of rows) {
    const item = JSON.parse(row.payloadJson);
    let score = 0;
    let scopeMatch = false;
    if (filterRequested) {
      const searchText = row.payloadJson.toLowerCase();
      const matchCount = terms.filter((term) => searchText.includes(term)).length;
      const itemPath = String(item.path ?? '');
      scopeMatch = paths.some((scopePath) => {
        const scopeDirectory = extname(scopePath) ? dirname(scopePath) : scopePath;
        const normalizedDirectory = scopeDirectory.replaceAll('\\', '/').replace(/\/$/, '');
        return itemPath.toLowerCase() === scopePath.toLowerCase()
          || itemPath.startsWith(`${normalizedDirectory}/`);
      });
      score = matchCount + (scopeMatch ? 20 : 0);
      const minimumMatches = paths.length > 0 && !scopeMatch ? 2 : 1;
      if (!scopeMatch && matchCount < minimumMatches) continue;
    }
    matches.push({ item, score, scopeMatch });
    if (!filterRequested && matches.length >= limit) break;
  }
  const summaryRow = database.prepare(`
    SELECT payload_json payloadJson
    FROM query_documents
    WHERE category = 'sensitive' AND record_kind = 'summary'
    LIMIT 1
  `).get();
  const summary = summaryRow ? JSON.parse(summaryRow.payloadJson) : {};
  const sourceBytesMaterialized = matches.reduce((total, match) => total + Buffer.byteLength(JSON.stringify(match.item), 'utf8'), 0)
    + Buffer.byteLength(JSON.stringify(summary), 'utf8');
  return {
    ready: true,
    source: 'sqlite-sensitive-data',
    view: normalizedView,
    matches,
    summary,
    sourceHash: projectedHash,
    scannedRecords: database.prepare("SELECT COUNT(*) count FROM query_documents WHERE category = 'sensitive' AND record_kind <> 'summary'").get().count,
    candidateRecords: rows.length,
    returnedRecords: matches.length,
    sourceBytesVerified: Buffer.byteLength(sourceText, 'utf8'),
    sourceBytesMaterialized,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function frontendRuntimeOwnerContext(database, query, candidatePaths, limit) {
  const started = performance.now();
  const sourcePath = '.llm-wiki/generated/frontend-contract-index.json';
  const projectedHash = database.prepare("SELECT value FROM metadata WHERE key = 'query_source:frontend-contracts'").get()?.value;
  if (!projectedHash) {
    return { ready: false, unavailableReason: 'frontend-contract-projection-missing', durationMs: Math.round((performance.now() - started) * 100) / 100 };
  }
  const currentHash = normalizedTextHash(readFileSync(resolve(repositoryRoot, sourcePath), 'utf8'));
  if (projectedHash !== currentHash) {
    return {
      ready: false,
      unavailableReason: 'frontend-contract-projection-stale',
      sourceHashes: { projected: projectedHash, current: currentHash },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const ignored = new Set(['change', 'component', 'frontend', 'improve', 'layout', 'result', 'style', 'template', 'visual', 'with']);
  const normalizedQuery = String(query ?? '').toLowerCase();
  const tokens = [...new Set([...normalizedQuery.matchAll(/[\p{L}\p{N}]{3,}/gu)].map((match) => match[0]).filter((token) => !ignored.has(token)))].sort();
  if (/(^|[^\p{L}\p{N}])ai($|[^\p{L}\p{N}])/iu.test(String(query ?? '')) && !tokens.includes('ai')) tokens.push('ai');
  tokens.sort();
  const paths = [...new Set((candidatePaths ?? []).map((path) => String(path).replaceAll('\\', '/').replace(/\/+$/, '')).filter(Boolean))]
    .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()) || left.localeCompare(right));
  const candidateScopes = paths.map((path) => {
    const absolutePath = resolve(repositoryRoot, path);
    const isDirectory = existsSync(absolutePath) && statSync(absolutePath).isDirectory();
    return { path, isDirectory, directory: isDirectory ? path : dirname(path).replaceAll('\\', '/') };
  });

  const predicates = [];
  const parameters = [];
  for (const token of tokens) {
    predicates.push('instr(lower(payload_json), ?) > 0');
    parameters.push(token.toLowerCase());
  }
  for (const { path, directory } of candidateScopes) {
    predicates.push("(lower(json_extract(payload_json, '$.path')) = lower(?) OR lower(json_extract(payload_json, '$.templatePath')) = lower(?) OR lower(json_extract(payload_json, '$.path')) LIKE lower(?))");
    parameters.push(path, path, `${directory}/%`);
  }
  const candidateRows = predicates.length === 0 ? [] : database.prepare(`
    SELECT record_key recordKey, source_ordinal sourceOrdinal, payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = 'component'
      AND (${predicates.join(' OR ')})
    ORDER BY source_ordinal
  `).all(...parameters);
  const components = candidateRows.map((row) => ({ row, component: JSON.parse(row.payloadJson) }));
  const ranked = components.map(({ row, component }) => {
    const componentPath = String(component.path ?? '').toLowerCase();
    const componentDirectory = dirname(componentPath).replaceAll('\\', '/');
    const templatePath = String(component.templatePath ?? '').toLowerCase();
    const stylePaths = (component.stylePaths ?? []).map((style) => String(style).toLowerCase());
    const directlyRequested = candidateScopes.some(({ path, isDirectory }) => isDirectory
      ? componentPath.startsWith(`${path.toLowerCase()}/`)
      : path.toLowerCase() === componentPath || path.toLowerCase() === templatePath || stylePaths.includes(path.toLowerCase()));
    const explicit = directlyRequested || candidateScopes.some(({ directory, isDirectory }) =>
      !isDirectory && directory.toLowerCase() === componentDirectory);
    const inputNames = (component.inputs ?? []).map((item) => String(item?.name ?? '')).filter(Boolean);
    const outputNames = (component.outputs ?? []).map((item) => String(item?.name ?? '')).filter(Boolean);
    const search = `${component.class ?? ''} ${component.selector ?? ''} ${componentPath} ${component.templatePath ?? ''} ${inputNames.join(' ')} ${outputNames.join(' ')}`.toLowerCase();
    const semanticScore = tokens.filter((token) => search.includes(token)).length;
    return { row, component, score: semanticScore + (explicit ? 100 : 0), explicit, directlyRequested };
  }).filter((item) => item.explicit || item.score > 0);
  const maximumScore = ranked.length === 0 ? null : Math.max(...ranked.map((item) => item.score));
  const directlyRequestedOwners = ranked.filter((item) => item.directlyRequested);
  const owners = (directlyRequestedOwners.length > 0 ? directlyRequestedOwners : ranked.filter((item) => item.score === maximumScore))
    .sort((left, right) => right.score - left.score
      || String(left.component.path ?? '').toLowerCase().localeCompare(String(right.component.path ?? '').toLowerCase())
      || String(left.component.path ?? '').localeCompare(String(right.component.path ?? '')))
    .slice(0, limit);

  const usedRecords = new Set(owners.map((owner) => owner.row.recordKey));
  const findFirstEdge = database.prepare(`
    SELECT record_key recordKey, payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = 'consumer'
      AND json_extract(payload_json, '$.componentPath') = ?
    ORDER BY json_extract(payload_json, '$.consumerPath') COLLATE NOCASE, source_ordinal
    LIMIT 1
  `);
  const findComponentByTemplate = database.prepare(`
    SELECT record_key recordKey, payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = 'component'
      AND json_extract(payload_json, '$.templatePath') = ? COLLATE NOCASE
    ORDER BY source_ordinal
    LIMIT 1
  `);
  const uniqueSorted = (values) => {
    const unique = new Map();
    for (const value of values.map((item) => String(item ?? '')).filter(Boolean)) {
      if (!unique.has(value.toLowerCase())) unique.set(value.toLowerCase(), value);
    }
    return [...unique.values()].sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()) || left.localeCompare(right));
  };
  const runtimeOwners = owners.map((match) => {
    const component = match.component;
    const chain = [];
    const visited = new Set();
    let current = component;
    for (let depth = 0; depth <= 5; depth += 1) {
      const currentPath = String(current?.path ?? '');
      if (!current || visited.has(currentPath)) break;
      visited.add(currentPath);
      const edgeRow = findFirstEdge.get(currentPath);
      if (!edgeRow) break;
      usedRecords.add(edgeRow.recordKey);
      const edge = JSON.parse(edgeRow.payloadJson);
      const consumerRow = findComponentByTemplate.get(String(edge.consumerPath ?? ''));
      if (consumerRow) usedRecords.add(consumerRow.recordKey);
      const consumer = consumerRow ? JSON.parse(consumerRow.payloadJson) : null;
      chain.push({
        depth: depth + 1,
        selector: String(edge.selector ?? ''),
        renderedBy: String(edge.consumerPath ?? ''),
        consumerComponent: String(consumer?.class ?? ''),
        consumerPath: String(consumer?.path ?? ''),
      });
      current = consumer;
    }
    const componentPath = String(component.path ?? '');
    const stylePaths = uniqueSorted(component.stylePaths ?? []);
    const stylePath = stylePaths[0] ?? '';
    return {
      class: String(component.class ?? ''),
      selector: String(component.selector ?? ''),
      componentPath,
      templatePath: String(component.templatePath ?? ''),
      stylePath,
      stylePaths,
      specPath: String(component.specPath ?? ''),
      score: match.score,
      explicitPathMatch: match.explicit,
      renderChain: chain,
      recommendedScope: uniqueSorted([componentPath, component.templatePath, ...stylePaths, component.specPath])
        .filter((path) => existsSync(resolve(repositoryRoot, path)) && statSync(resolve(repositoryRoot, path)).isFile()),
    };
  });
  const runtimeOwner = {
    schemaVersion: 1,
    query: String(query ?? ''),
    candidatePaths: paths,
    ownerCount: runtimeOwners.length,
    confidence: runtimeOwners.length === 1 && (runtimeOwners[0].explicitPathMatch || runtimeOwners[0].score >= 2)
      ? 'high' : runtimeOwners.length > 0 ? 'medium' : 'low',
    owners: runtimeOwners,
    note: 'Confirm the visible entry action and rendered consumer chain in current templates before editing the recommended scope.',
  };
  return {
    ready: true,
    source: 'sqlite-query-documents',
    sourceHash: projectedHash,
    scannedRecords: database.prepare("SELECT COUNT(*) count FROM query_documents WHERE category = 'frontend-contracts'").get().count,
    candidateRecords: candidateRows.length,
    returnedRecords: usedRecords.size,
    runtimeOwner,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function frontendTraceContext(database, query, limit) {
  const started = performance.now();
  const frontendPath = '.llm-wiki/generated/frontend-index.json';
  const contractPath = '.llm-wiki/generated/frontend-contract-index.json';
  const projectedFrontendHash = database.prepare("SELECT content_hash contentHash FROM compiled_indexes WHERE index_name = 'frontend'").get()?.contentHash;
  const projectedContractHash = database.prepare("SELECT value FROM metadata WHERE key = 'query_source:frontend-contracts'").get()?.value;
  if (!projectedFrontendHash || !projectedContractHash) {
    return { ready: false, unavailableReason: 'frontend-trace-projection-missing', durationMs: Math.round((performance.now() - started) * 100) / 100 };
  }
  const currentFrontendHash = normalizedTextHash(readFileSync(resolve(repositoryRoot, frontendPath), 'utf8'));
  const currentContractHash = normalizedTextHash(readFileSync(resolve(repositoryRoot, contractPath), 'utf8'));
  if (projectedFrontendHash !== currentFrontendHash || projectedContractHash !== currentContractHash) {
    return {
      ready: false,
      unavailableReason: 'frontend-trace-projection-stale',
      sourceHashes: {
        frontend: { projected: projectedFrontendHash, current: currentFrontendHash },
        frontendContract: { projected: projectedContractHash, current: currentContractHash },
      },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const queryText = String(query ?? '').toLowerCase();
  const queryTerms = [...new Set(queryText.match(/[a-z0-9]+/g) ?? [])].filter((term) => term.length >= 3).sort();
  const symbolRows = database.prepare(`
    SELECT record_key recordKey, source_ordinal sourceOrdinal, payload_json payloadJson
    FROM compiled_index_records
    WHERE index_name = 'frontend' AND record_kind = 'symbol'
    ORDER BY source_ordinal
  `).all();
  const symbols = symbolRows.map((row) => ({ row, value: JSON.parse(row.payloadJson) }));
  const matches = symbols.map(({ row, value: symbol }) => {
    const selector = String(symbol.selector ?? '');
    const searchable = `${symbol.name ?? ''} ${selector} ${symbol.path ?? ''}`.toLowerCase();
    const matchedTerms = queryTerms.filter((term) => searchable.includes(term));
    let score = matchedTerms.length * 10;
    if (String(symbol.name ?? '').toLowerCase() === queryText || selector.toLowerCase() === queryText) score += 100;
    return { row, symbol, score, matchedTerms };
  }).filter((match) => match.score > 0)
    .sort((left, right) => right.score - left.score
      || String(left.symbol.name ?? '').toLowerCase().localeCompare(String(right.symbol.name ?? '').toLowerCase())
      || left.row.sourceOrdinal - right.row.sourceOrdinal)
    .slice(0, limit);
  const scannedRecords = symbolRows.length + database.prepare("SELECT COUNT(*) count FROM compiled_index_records WHERE index_name = 'frontend' AND record_kind = 'route'").get().count
    + database.prepare("SELECT COUNT(*) count FROM query_documents WHERE category = 'frontend-contracts'").get().count;
  if (matches.length === 0) {
    return {
      ready: true,
      source: 'sqlite-compiled-trace',
      sourceHashes: { frontend: projectedFrontendHash, frontendContract: projectedContractHash },
      scannedRecords,
      candidateRecords: 0,
      returnedRecords: 0,
      trace: { matched: false, query: String(query ?? ''), traces: [] },
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }

  const routeRows = database.prepare(`
    SELECT record_key recordKey, source_ordinal sourceOrdinal, payload_json payloadJson
    FROM compiled_index_records
    WHERE index_name = 'frontend' AND record_kind = 'route'
    ORDER BY source_ordinal
  `).all();
  const routes = routeRows.map((row) => ({ row, value: JSON.parse(row.payloadJson) }));
  const documentCache = new Map();
  const getDocument = (path) => {
    if (!documentCache.has(path)) {
      const absolutePath = resolve(repositoryRoot, path);
      documentCache.set(path, existsSync(absolutePath) ? readFileSync(absolutePath, 'utf8') : null);
    }
    return documentCache.get(path);
  };
  let ts;
  try {
    ts = createRequire(resolve(dependencyRoot, 'FoodDiary.Web.Client/package.json'))('typescript');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  const sourceReader = createFrontendTraceSourceReader(ts, getDocument, symbols, routes);
  const compareText = (left, right) => String(left ?? '').toLowerCase().localeCompare(String(right ?? '').toLowerCase())
    || String(left ?? '').localeCompare(String(right ?? ''));
  const uniqueSorted = (items, compare, key) => {
    const sorted = [...items].sort(compare);
    const seen = new Set();
    return sorted.filter((item) => {
      const identity = key(item).toLowerCase();
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
  };
  const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const symbolNameCounts = new Map();
  for (const { value: symbol } of symbols) symbolNameCounts.set(symbol.name, (symbolNameCounts.get(symbol.name) ?? 0) + 1);
  const findConsumers = (symbol) => {
    const pattern = new RegExp(`\\b${escapeRegex(symbol.name)}\\b`, 'iu');
    const found = [];
    for (const { value: candidate } of symbols) {
      if (candidate.path === symbol.path) continue;
      const source = getDocument(String(candidate.path ?? ''));
      if (source === null || !pattern.test(source)) continue;
      if (symbolNameCounts.get(symbol.name) > 1 && ![...sourceReader.namedImports(candidate.path).values()]
        .some((binding) => binding.path === symbol.path && binding.name === symbol.name)) continue;
      found.push(candidate);
    }
    return uniqueSorted(found,
      (left, right) => compareText(left.path, right.path) || compareText(left.name, right.name),
      (item) => `${item.path}\0${item.name}`);
  };
  const componentBySource = database.prepare(`
    SELECT record_key recordKey, payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = 'component'
      AND json_extract(payload_json, '$.class') = ? COLLATE NOCASE
      AND path = ? COLLATE NOCASE
    ORDER BY source_ordinal LIMIT 1
  `);
  const consumersByComponent = database.prepare(`
    SELECT record_key recordKey, payload_json payloadJson
    FROM query_documents
    WHERE category = 'frontend-contracts' AND record_kind = 'consumer'
      AND json_extract(payload_json, '$.component') = ? COLLATE NOCASE
      AND json_extract(payload_json, '$.componentPath') = ? COLLATE NOCASE
    ORDER BY source_ordinal
  `);
  const usedRecords = new Set();
  const traces = [];
  for (const match of matches) {
    usedRecords.add(`frontend:${match.row.recordKey}`);
    const target = match.symbol;
    const related = [];
    const queue = [{ symbol: target, depth: 0, relation: 'target' }];
    const visited = new Set();
    while (queue.length > 0 && related.length < 40) {
      const current = queue.shift();
      const identity = `${current.symbol.path}\0${current.symbol.name}`;
      if (visited.has(identity)) continue;
      visited.add(identity);
      if (current.depth > 0) {
        related.push({
          name: current.symbol.name,
          role: current.symbol.role,
          path: current.symbol.path,
          line: current.symbol.line,
          relation: current.relation,
          depth: current.depth,
          ...(current.fromPath ? { fromPath: current.fromPath, evidence: 'relative-value-import' } : {}),
        });
      }
      if (current.depth >= 6) continue;
      for (const consumer of findConsumers(current.symbol)) {
        queue.push({ symbol: consumer, depth: current.depth + 1, relation: 'consumer' });
      }
      for (const dependency of sourceReader.dependencies(current.symbol, current.relation !== 'consumer')) {
        queue.push({ symbol: dependency, depth: current.depth + 1, relation: 'dependency', fromPath: current.symbol.path });
      }
    }
    const upstream = related.filter((item) => item.relation === 'consumer');
    const componentRow = componentBySource.get(target.name, target.path);
    if (componentRow) usedRecords.add(`contract:${componentRow.recordKey}`);
    const componentContract = componentRow ? JSON.parse(componentRow.payloadJson) : null;
    const selectorRows = componentContract ? consumersByComponent.all(target.name, target.path) : [];
    for (const row of selectorRows) usedRecords.add(`contract:${row.recordKey}`);
    const selectorValues = selectorRows.map((row) => JSON.parse(row.payloadJson));
    const selectorConsumers = selectorValues.length === 0 ? null : selectorValues.length === 1 ? selectorValues[0] : selectorValues;
    const relatedPaths = uniqueSorted([
      String(target.path ?? ''),
      ...related.map((item) => String(item.path ?? '')),
      ...selectorValues.map((item) => String(item.consumerPath ?? '')),
    ].filter(Boolean), compareText, (item) => item);
    let apiRows = [];
    if (relatedPaths.length > 0) {
      const placeholders = relatedPaths.map(() => '?').join(',');
      apiRows = database.prepare(`
        SELECT record_key recordKey, payload_json payloadJson
        FROM query_documents
        WHERE category = 'frontend-contracts' AND record_kind = 'api-call'
          AND lower(path) IN (${placeholders})
      `).all(...relatedPaths.map((path) => path.toLowerCase()));
    }
    for (const row of apiRows) usedRecords.add(`contract:${row.recordKey}`);
    const apiCalls = uniqueSorted(apiRows.map((row) => JSON.parse(row.payloadJson)),
      (left, right) => compareText(left.path, right.path) || Number(left.line ?? 0) - Number(right.line ?? 0),
      (item) => `${item.path}\0${item.line}`);
    const selectedRoutes = uniqueSorted(sourceReader.routesForSymbol(target, relatedPaths).map(({ rows, value }) => {
      for (const row of rows) usedRecords.add(`frontend:${row.recordKey}`);
      return value;
    }),
    (left, right) => compareText(left.source, right.source) || Number(left.line ?? 0) - Number(right.line ?? 0),
    (item) => `${item.source}\0${item.line}\0${item.path}`);
    const sortedRelated = uniqueSorted(related,
      (left, right) => left.depth - right.depth || compareText(left.relation, right.relation) || compareText(left.path, right.path) || compareText(left.name, right.name),
      (item) => `${item.depth}\0${item.relation}\0${item.path}\0${item.name}`);
    const sortedUpstream = uniqueSorted(upstream,
      (left, right) => left.depth - right.depth || compareText(left.path, right.path) || compareText(left.name, right.name),
      (item) => `${item.depth}\0${item.path}\0${item.name}`);
    const testPaths = uniqueSorted([String(target.path ?? ''), ...related.map((item) => String(item.path ?? ''))]
      .map((path) => path.replace(/\.ts$/i, '.spec.ts')).filter((path) => path && existsSync(resolve(repositoryRoot, path))), compareText, (item) => item);
    traces.push({
      symbol: target,
      match: { score: match.score, queryTerms, matchedTerms: match.matchedTerms },
      routes: selectedRoutes,
      relatedSymbols: sortedRelated,
      upstreamConsumers: sortedUpstream,
      selectorConsumers,
      contract: componentContract,
      apiCalls,
      tests: testPaths,
    });
  }
  return {
    ready: true,
    source: 'sqlite-compiled-trace',
    sourceHashes: { frontend: projectedFrontendHash, frontendContract: projectedContractHash },
    scannedRecords,
    candidateRecords: matches.length,
    returnedRecords: usedRecords.size,
    trace: { matched: true, query: String(query ?? ''), traces },
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function findSymbols(database, query, limit) {
  const exactCount = database.prepare('SELECT COUNT(*) count FROM symbols WHERE name = ? COLLATE NOCASE').get(query).count;
  return database.prepare(`
    SELECT s.id, s.name, s.kind, s.line, s.symbol_id symbolId, f.path, f.language
    FROM symbols s JOIN files f ON f.id = s.file_id
    WHERE ${exactCount > 0 ? 's.name = ? COLLATE NOCASE' : 's.name LIKE ? COLLATE NOCASE'}
    ORDER BY CASE WHEN s.kind = 'method' THEN 1 ELSE 0 END, length(s.name), f.path, s.line
    LIMIT ?
  `).all(exactCount > 0 ? query : `%${query}%`, limit);
}

function consumers(database, query, limit) {
  const symbols = findSymbols(database, query, 50);
  const names = [...new Set(symbols.map((symbol) => symbol.name))];
  if (names.length === 0) {
    const rows = database.prepare(`
      SELECT DISTINCT e.target symbol, f.path, f.language, e.kind relationKind, 'typed' source
      FROM typed_edges e JOIN files f ON f.id = e.file_id
      WHERE e.target = ? COLLATE NOCASE OR e.target LIKE ? COLLATE NOCASE
      ORDER BY CASE WHEN e.target = ? COLLATE NOCASE THEN 0 ELSE 1 END, f.path LIMIT ?
    `).all(query, `${query}.%`, query, limit);
    return { query, symbols: [], consumers: rows };
  }
  const placeholders = names.map(() => '?').join(',');
  const symbolIds = [...new Set(symbols.map((symbol) => symbol.symbolId).filter(Boolean))];
  const idClause = symbolIds.length > 0 ? ` OR e.target_id IN (${symbolIds.map(() => '?').join(',')})` : '';
  // Metadata lookups use a qualified string literal, not an identifier token.
  // Match the declaration's full name so unrelated namespaces stay distinct.
  const qualifiedTypes = symbols
    .filter(({ language, kind, symbolId }) => language === 'csharp' && kind !== 'method' && kind !== 'constructor' && symbolId?.startsWith('global::'))
    .map(({ symbolId }) => symbolId.slice('global::'.length));
  const literalClause = qualifiedTypes.length > 0
    ? ` OR (e.kind = 'qualified-name-literal' AND e.target IN (${qualifiedTypes.map(() => '?').join(',')}))` : '';
  const paths = new Set(symbols.map((symbol) => symbol.path));
  const typedRows = database.prepare(`
    SELECT DISTINCT e.target symbol, f.path, f.language, e.kind relationKind, 'typed' source
    FROM typed_edges e JOIN files f ON f.id = e.file_id
    WHERE (e.target IN (${placeholders}) COLLATE NOCASE ${idClause}${literalClause})
    ORDER BY f.path LIMIT ?
  `).all(...names, ...symbolIds, ...qualifiedTypes, limit * 2).filter((row) => !paths.has(row.path));
  const typedPaths = new Set(typedRows.map((row) => row.path));
  const tokenRows = database.prepare(`
    SELECT DISTINCT t.token symbol, f.path, f.language
    FROM file_tokens t JOIN files f ON f.id = t.file_id
    WHERE t.token IN (${placeholders}) COLLATE NOCASE
      AND EXISTS (
        SELECT 1 FROM symbols declaration
        JOIN files declaration_file ON declaration_file.id = declaration.file_id
        WHERE declaration.name = t.token COLLATE NOCASE AND declaration_file.language = f.language
      )
    ORDER BY f.path LIMIT ?
  `).all(...names, limit * 3)
    .filter((row) => !paths.has(row.path) && !typedPaths.has(row.path))
    .map((row) => ({ ...row, relationKind: null, source: 'token' }));
  return { query, symbols, consumers: [...typedRows, ...tokenRows].slice(0, limit) };
}

// A test of an extension method or of an implementation resolved through DI
// may never spell the implementing class. Restrict these indirect links to
// explicitly selected files and require evidence in the existing projection.
function focusedTestHints(database, requested, declarations, consumers, limit) {
  const explicit = new Set(requested);
  const owners = declarations.filter(({ name, path }) => name && explicit.has(path) &&
    path.endsWith('.cs') && !path.includes('/tests/'));
  if (!owners.length) return [];
  const related = database.prepare(`
    WITH owners AS MATERIALIZED (
      SELECT f.id, json_extract(a.value, '$.name') AS symbol
      FROM json_each(?) a JOIN files f ON f.path = json_extract(a.value, '$.path')
    )
    SELECT DISTINCT o.symbol, t.path
    FROM owners o
    CROSS JOIN symbols ts ON ts.name = o.symbol || 'Tests' COLLATE NOCASE
    CROSS JOIN files t ON t.id = ts.file_id
    JOIN typed_edges ns ON ns.file_id = o.id AND ns.kind = 'declared-namespace'
    JOIN typed_edges i ON i.file_id = t.id AND i.kind = 'namespace-import' AND i.target = ns.target
    WHERE t.path GLOB '*/tests/*Tests.cs' AND EXISTS (
      SELECT 1 FROM symbols m JOIN typed_edges c ON c.file_id = t.id AND c.kind = 'method-call' AND c.target = m.name
      WHERE m.file_id = o.id AND m.kind = 'method'
    )
    UNION
    SELECT o.symbol, t.path
    FROM owners o
    CROSS JOIN typed_edges port ON port.file_id = o.id AND port.kind = 'type-inheritance' AND port.target = 'I' || o.symbol
    CROSS JOIN symbols s ON s.name = port.target COLLATE NOCASE AND s.kind = 'interface'
    CROSS JOIN typed_edges ns ON ns.file_id = s.file_id AND ns.kind = 'declared-namespace'
    CROSS JOIN file_tokens tok ON tok.token = port.target COLLATE NOCASE
    CROSS JOIN files t ON t.id = tok.file_id
    JOIN typed_edges i ON i.file_id = t.id AND i.kind = 'namespace-import' AND i.target = ns.target
    WHERE t.path GLOB '*/tests/*Tests.cs' AND EXISTS (
      SELECT 1 FROM typed_edges ownerNs WHERE ownerNs.file_id = o.id
        AND ownerNs.kind IN ('namespace-import', 'declared-namespace') AND ownerNs.target = ns.target
    )
    ORDER BY 1, 2 LIMIT ?
  `).all(JSON.stringify(owners.filter(({ name, path }) => basename(path) === name + '.cs')), limit);
  const names = new Set(owners.map(owner => owner.name));
  const scored = new Map();
  for (const { symbol, path } of [...related, ...consumers]) {
    if (!names.has(symbol) || !path.includes('/tests/') || !path.endsWith('.cs') || explicit.has(path)) continue;
    const test = basename(path, '.cs');
    // Partial suites name the operation after a dot, e.g. .UpdateCommandTests.
    const operation = test.includes('.') ? test.split('.').at(-1).replace(/Tests$/, '') : '';
    const subject = symbol.replace(/^I(?=[A-Z])/, '').replace(/[A-Z][a-z0-9]+$/, '');
    const subjectMatch = /[a-z][A-Z]/.test(subject) && test.replace(/(?:Integration)?Tests$/, '') === subject;
    const terms = operation.match(/[A-Z][a-z0-9]+/g) ?? [];
    const words = symbol.match(/[A-Z][a-z0-9]+/g) ?? [];
    const affinity = terms.some(term => !['Command', 'Query', 'Handler', 'Service'].includes(term) && words.includes(term));
    const score = test === symbol + 'Tests' ? 100 : test === symbol + 'IntegrationTests' ? 90 :
      subjectMatch ? 40 : affinity ? 20 : 0;
    if (score > (scored.get(path) ?? 0)) scored.set(path, score);
  }
  return [...scored].sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'en'))
    .slice(0, limit).map(([path]) => path);
}

function impact(database, paths, limit, testPlan = false) {
  const requested = paths.map((path) => path.replaceAll('\\', '/').replace(/\/$/, ''));
  const normalized = [...new Set(requested.flatMap((path) => {
    const rows = database.prepare('SELECT path FROM files WHERE path = ? OR path LIKE ? ORDER BY path').all(path, `${path}/%`);
    return rows.length > 0 ? rows.map((row) => row.path) : [path];
  }))];
  if (normalized.length === 0) return { paths: [], declaredSymbols: [], consumers: [], references: [] };
  const placeholders = normalized.map(() => '?').join(',');
  const declaredSymbols = database.prepare(`
    SELECT s.name, s.kind, s.line, f.path FROM symbols s JOIN files f ON f.id = s.file_id
    WHERE f.path IN (${placeholders}) ORDER BY f.path, s.line
  `).all(...normalized);
  const boundarySymbols = declaredSymbols.filter((symbol) => symbol.kind !== 'method');
  const names = [...new Set(boundarySymbols.map((symbol) => symbol.name))];
  let downstream = [];
  if (names.length > 0) {
    const nameSlots = names.map(() => '?').join(',');
    downstream = database.prepare(`
      WITH consumer_symbols AS (
        SELECT file_id, token FROM file_tokens WHERE token IN (${nameSlots}) COLLATE NOCASE
        UNION
        SELECT file_id, target AS token FROM typed_edges WHERE kind = 'named-import' AND target IN (${nameSlots}) COLLATE NOCASE
      )
      SELECT DISTINCT t.token symbol, f.path, f.language FROM consumer_symbols t JOIN files f ON f.id = t.file_id
      WHERE f.path NOT IN (${placeholders})
        AND EXISTS (
          SELECT 1 FROM symbols declaration
          JOIN files declaration_file ON declaration_file.id = declaration.file_id
          WHERE declaration.name = t.token COLLATE NOCASE AND declaration_file.language = f.language
        )
      ORDER BY f.path LIMIT ?
    `).all(...names, ...names, ...normalized, limit);
  }
  const references = database.prepare(`
    SELECT DISTINCT t.token symbol, s.kind, sf.path declarationPath, f.path sourcePath
    FROM files f JOIN file_tokens t ON t.file_id = f.id
    JOIN symbols s ON s.name = t.token COLLATE NOCASE AND s.kind <> 'method'
    JOIN files sf ON sf.id = s.file_id
    WHERE f.path IN (${placeholders}) AND sf.path NOT IN (${placeholders}) AND sf.language = f.language
    ORDER BY sf.path LIMIT ?
  `).all(...normalized, ...normalized, limit);
  const result = { requestedPaths: requested, paths: normalized, declaredSymbols, consumers: downstream, references };
  if (testPlan) result.testHints = focusedTestHints(database, requested, boundarySymbols, downstream, limit);
  return result;
}

function trace(database, query, limit) {
  const direct = consumers(database, query, limit);
  const paths = direct.symbols.map((symbol) => symbol.path);
  const namespaceFilters = database.prepare(`
    SELECT f.path, e.line, e.target namespace,
      (SELECT COUNT(DISTINCT declaration_file.id)
       FROM typed_edges declaration
       JOIN files declaration_file ON declaration_file.id = declaration.file_id
       WHERE declaration.kind = 'declared-namespace'
         AND (declaration.target = e.target COLLATE NOCASE OR declaration.target LIKE (e.target || '.%') COLLATE NOCASE)) matchedDeclarations
    FROM typed_edges e JOIN files f ON f.id = e.file_id
    WHERE e.kind = 'namespace-filter' AND (e.target = ? COLLATE NOCASE OR e.target LIKE ? COLLATE NOCASE OR ? LIKE (e.target || '.%') COLLATE NOCASE)
    ORDER BY f.path, e.line LIMIT ?
  `).all(query, `${query}.%`, query, limit);
  return { query, ...direct, namespaceFilters, impact: impact(database, paths, limit) };
}

function rankedTrace(database, query, limit, filters = {}) {
  const direct = trace(database, query, limit);
  const originalSymbolCount = direct.symbols.length;
  direct.symbols = direct.symbols.filter((row) => traceCandidateMatchesScope(row, filters));
  direct.consumers = direct.consumers.filter((row) => traceCandidateMatchesScope(row, filters));
  direct.namespaceFilters = direct.namespaceFilters.filter((row) => traceCandidateMatchesScope({ ...row, language: 'csharp' }, filters));
  if (direct.symbols.length !== originalSymbolCount) direct.impact = impact(database, direct.symbols.map((row) => row.path), limit);
  const [owner] = direct.symbols;
  if (direct.symbols.length === 1 && owner.language === 'csharp' && owner.name === query && owner.kind !== 'method') {
    direct.tests = focusedTestHints(database, [owner.path], [owner], direct.consumers, limit)
      .filter(path => traceCandidateMatchesScope({ path, language: 'csharp' }, filters)).map(path => ({ path }));
  }
  if (direct.symbols.length > 0 || direct.consumers.length > 0 || direct.namespaceFilters.length > 0) return { ...direct, candidates: [] };
  const terms = [...new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter((term) => term.length >= 3);
  const backendTerms = new Set(['smtp', 'persistence', 'repository', 'readiness', 'telemetry', 'outbox', 'hosted', 'service', 'handler', 'worker', 'database', 'infrastructure']);
  const desiredKind = (filters.symbolKind ?? '').toLowerCase();
  const moduleTerm = (filters.module ?? '').toLowerCase();
  const prefix = (filters.pathPrefix ?? '').replaceAll('\\', '/').toLowerCase();
  const rows = database.prepare('SELECT s.name, s.kind, s.line, f.path, f.language FROM symbols s JOIN files f ON f.id=s.file_id').all();
  const candidates = rows.flatMap((row) => {
    const path = row.path.toLowerCase();
    const name = row.name.toLowerCase();
    if (!traceCandidateMatchesScope(row, filters)) return [];
    if (desiredKind && desiredKind !== 'any' && !name.includes(desiredKind) && row.kind.toLowerCase() !== desiredKind) return [];
    const matched = terms.filter((term) => name.includes(term) || path.includes(term));
    if (matched.length === 0) return [];
    const reasons = [];
    let score = matched.length * 12;
    if (matched.length >= 2) { score += matched.length * 8; reasons.push(`${matched.length} query tokens match one candidate`); }
    if (moduleTerm && path.includes(moduleTerm)) { score += 40; reasons.push(`bounded context ${filters.module}`); }
    if (prefix && path.startsWith(prefix)) { score += 50; reasons.push(`path prefix ${filters.pathPrefix}`); }
    if ([...backendTerms].some((term) => terms.includes(term))) {
      if (row.language === 'csharp') { score += 25; reasons.push('backend intent and C# symbol'); }
      if (path.startsWith('fooddiary.web.client/')) { score -= 40; reasons.push('frontend penalty for backend intent'); }
    }
    if (/(^|\/)(?:tests?|[^/]+\.tests?)(\/|$)/.test(path)) { score -= 45; reasons.push('test candidate ranked after production'); }
    if (/hostedservice|backgroundservice|worker/.test(name)) score += 18;
    if (/service|handler|repository|controller/.test(name)) score += 12;
    if (reasons.length === 0) reasons.push(`matched tokens: ${matched.join(', ')}`);
    return [{ ...row, score, matchedTerms: matched, reasons }];
  }).sort((left, right) => right.score - left.score || left.path.localeCompare(right.path)).slice(0, limit);
  return {
    ...direct,
    candidates: candidates.map((item, index) => ({ ...item, confidence: item.score >= 80 ? 'high' : item.score >= 40 ? 'medium' : 'low', rank: index + 1 })),
    ranking: { queryTerms: terms, layer: filters.layer ?? 'Auto', module: filters.module ?? null, symbolKind: filters.symbolKind ?? 'Any', pathPrefix: filters.pathPrefix ?? null },
  };
}

function searchTerms(query) {
  const direct = directSearchTerms(query);
  const expanded = [...direct];
  for (const term of direct) expanded.push(...englishMorphologicalVariants(term));
  expanded.push(...configuredSearchTermExpansions(direct, expanded));
  return [...new Set(expanded)].slice(0, Number(contextSearchRanking.maximumQueryTerms ?? 24));
}

function rankingTerms(query) {
  const direct = directSearchTerms(query);
  const inflected = query.includes('?') || /^(?:where|find|locate|which|где|как|какие|найди|нужно|хочу)(?:\s|$)/i.test(query) ? direct.flatMap(englishMorphologicalVariants) : [];
  return [...new Set([...direct, ...inflected, ...configuredSearchTermExpansions(direct, [...direct, ...inflected])])]
    .slice(0, Number(contextSearchRanking.maximumQueryTerms ?? 24));
}

function directSearchTerms(query) {
  const stopTerms = new Set(contextSearchRanking.stopTerms ?? []);
  return [...new Set([...(expandSearchText(query)
    .toLowerCase()
    .match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? []), ...hyphenatedIdentifierTerms(query)])]
    .filter((term) => term.length >= 2 && !stopTerms.has(term));
}

function configuredSearchTermExpansions(direct, contextSeed = direct) {
  const expanded = [];
  const configuredTerms = contextSearchRanking.queryTermExpansions ?? {};
  for (const term of direct) {
    for (const [termGroup, expansions] of Object.entries(configuredTerms)) {
      if (termGroup.split('|').includes(term)) expanded.push(...(expansions.includes('@inflect') ? englishMorphologicalVariants(term).slice(0, 1) : expansions));
    }
    for (const [prefixGroup, expansions] of Object.entries(contextSearchRanking.queryPrefixExpansions ?? {})) {
      if (prefixGroup.split('|').some((prefix) => prefix.endsWith('$') ? term === prefix.slice(0, -1) : term.startsWith(prefix))) expanded.push(...expansions);
    }
  }
  const seen = new Set([...contextSeed, ...expanded]);
  for (const rule of contextSearchRanking.queryContextExpansions ?? []) {
    if (rule.requiredTerms.every(group => group.split('|').some(term => seen.has(term)))) {
      for (const term of rule.terms) { if (!seen.has(term)) { expanded.push(term); seen.add(term); } }
    }
  }
  return expanded;
}

function negatedRoleTermGroups(query) {
  const policy = contextSearchRanking.negatedRolePenalty ?? {};
  const markers = (policy.markers ?? ['not', 'не']).map((marker) => String(marker).toLowerCase());
  const roleTerms = new Set((policy.roleTerms ?? []).map((term) => String(term).toLowerCase()));
  if (markers.length === 0 || roleTerms.size === 0) return [];
  const markerPattern = markers.map((marker) => marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const expression = new RegExp(`(?:^|\\s)(?:${markerPattern})\\s+(.+?)(?=(?:\\s+(?:и\\s+)?(?:${markerPattern})\\s+)|[,;:—–]|\\s+(?:а|but)\\s+|$)`, 'giu');
  return [...expandSearchText(query).toLowerCase().matchAll(expression)]
    .map((match) => directSearchTerms(match[1]).flatMap((term) =>
      roleTerms.has(term)
        ? [term]
        : configuredSearchTermExpansions([term]).filter((expanded) => roleTerms.has(expanded))))
    .map((terms) => [...new Set(terms)])
    .filter((terms) => terms.length > 0);
}

function negatedRoleAlternatives(negativeRoleGroups) {
  const configured = contextSearchRanking.negatedRoleAlternatives ?? {};
  return [...new Set(negativeRoleGroups
    .flat()
    .flatMap((term) => configured[term] ?? []))];
}

const explicitSourceReason = 'explicit source in identifier list';

// Keep the grammar and scope restrictions aligned with ExplicitSourceFiles.
function explicitSourceFiles(query, changeType, moduleTerm, scopes, explicitlyRequestsTest) {
  if (moduleTerm || scopes.length > 1 || explicitlyRequestsTest) return [];
  const words = query.trim().split(/[ ,\t\n\r]+/).filter(Boolean);
  if (words.length < 2 || words.length > 20) return [];
  if (['any', 'frontend'].includes(changeType) && !scopes.length &&
      words.every(word => /^[a-z0-9][a-z0-9.-]*\.(?:html|scss|css|ts)$/i.test(word) && !/\.(?:spec|test)\.ts$/i.test(word))) {
    return [...new Set(words.map(word => word.toLowerCase()))];
  }
  if (!['any', 'backend', 'database', 'api'].includes(changeType) ||
      (scopes.length && !scopes[0].endsWith('.cs'))) return [];
  const names = words.map(word => word.replace(/\.cs$/i, ''));
  if (!names.every(name => /^[A-Z][A-Za-z0-9]+$/.test(name) && /[a-z0-9][A-Z]/.test(name))) return [];
  const files = [...new Set(names.map(name => name.toLowerCase() + '.cs'))];
  return files.length >= 2 ? files : [];
}

// Mirror SqliteContextSearchReader.NamedSources. Literal lists outrank inferred
// roles, with small margins below the single-symbol and member lookup scores.
function namedSources(query, candidates) {
  const words = query.split(/[ ,\t\n\r]+/).filter(Boolean);
  if (words.length < 2 || words.length > 8 || !/^[A-Z]/.test(words[0]) || !/[a-z0-9][A-Z]/.test(words[0])) return null;
  const names = [...new Set(words.filter(word => /^[A-Z][a-zA-Z0-9]+$/.test(word) && /[a-z0-9][A-Z]/.test(word)))];
  if (names.length < 2) return null;
  const priority = 700_000;
  const matches = new Map();
  const representedNames = new Set();
  const portModules = new Set();
  const members = [];
  const namedPort = names.length >= 3 && /^I[A-Z]/.test(names[0]);
  for (const item of candidates) {
    const path = String(item.path ?? '').replaceAll('\\', '/');
    if (!path.endsWith('.cs') || /(^|\/)(?:tests?|[^/]+\.tests?)(\/|$)/i.test(path)) continue;
    const stem = basename(path, '.cs');
    const nameIndex = names.indexOf(stem);
    const baseScore = item.recordType === 'code' ? priority : priority - 1;
    if (nameIndex >= 0) {
      representedNames.add(nameIndex);
      matches.set(item, { score: baseScore - 2 * nameIndex, reason: explicitSourceReason });
    }
    const parts = path.split('/', 4);
    if (parts.length !== 4 || parts[0] !== 'Modules') continue;
    if (namedPort && item.recordType === 'code') {
      const declarations = String(item.title).split('\n')[0].split(/\s+/);
      if (names.slice(1).every(name => declarations.includes(name))) {
        if (nameIndex === 0) portModules.add(parts[1]);
        else if (!/^I[A-Z]/.test(stem)) members.push([item, parts[1]]);
      }
    }
    const moduleIndex = names.indexOf(parts[1]);
    if (names.length === words.length && moduleIndex >= 0 && parts[2] === 'Application' && parts[3] === 'Queries' &&
        (stem === 'Get' + parts[1] + 'QueryHandler' ||
         (parts[1].endsWith('s') && stem === 'Get' + parts[1].slice(0, -1) + 'QueryHandler'))) {
      representedNames.add(moduleIndex);
      matches.set(item, { score: baseScore - 2 * moduleIndex, reason: 'named module query handler' });
    }
  }
  for (const [item, module] of members) {
    if (portModules.has(module)) matches.set(item, { score: priority + 1, reason: 'declared members in named interface module' });
  }
  return representedNames.size >= 2 || portModules.size > 0 ? matches : null;
}

function searchContext(database, query, limit, filters = {}, batchState) {
  const started = performance.now();
  const negativeRoleGroups = negatedRoleTermGroups(query);
  const negativeRoleTerms = new Set(negativeRoleGroups.flat());
  const alternativeTerms = negatedRoleAlternatives(negativeRoleGroups);
  const maximumQueryTerms = Number(contextSearchRanking.maximumQueryTerms ?? 24);
  const terms = [...new Set([
    ...searchTerms(query).filter((term) => !negativeRoleTerms.has(term)),
    ...alternativeTerms,
  ])].slice(0, maximumQueryTerms);
  const directTerms = directSearchTerms(query).filter((term) => !negativeRoleTerms.has(term));
  const boostTerms = [...new Set([
    ...rankingTerms(query).filter((term) => !negativeRoleTerms.has(term)),
    ...alternativeTerms,
  ])].slice(0, maximumQueryTerms);
  const explicitlyRequestsTest = boostTerms.includes('test');
  const explicitlyRequestsMcp = /(^|\W)mcp(\W|$)/iu.test(String(query));
  const requestsGuidance = boostTerms.some((term) =>
    ['agent', 'agents', 'guide', 'guidance', 'instruction', 'instructions'].includes(term)) ||
    (boostTerms.some((term) => ['policy', 'rule', 'rules'].includes(term)) &&
      boostTerms.some((term) => ['repository', 'project', 'module', 'convention', 'access', 'readonly'].includes(term)));
  const fingerprint = database.prepare("SELECT value FROM metadata WHERE key='context_search_fingerprint'").get()?.value ?? null;
  const indexedDocuments = batchState?.indexedDocuments ?? contextDocumentCount(database);
  if (terms.length === 0 || !fingerprint || indexedDocuments === 0) {
    return {
      query,
      queryTerms: terms,
      ready: false,
      indexedDocuments,
      fingerprint,
      records: [],
      durationMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
  // Match short acronyms exactly: EF must not recall EffectiveFrom (or AI Aisle).
  const ftsTerms = new Map(terms.map((term) => [term, `"${term.replaceAll('"', '""')}"${term.length > 2 ? '*' : ''}`]));
  const match = [...ftsTerms.values()].join(' OR ');
  const candidateLimit = Number(contextSearchRanking.candidatePoolLimit ?? 500);
  const candidates = findLexicalCandidates(database, match, candidateLimit);
  // Prefix expansion already matches every longer inflection; counting it again
  // overweights common words and can crowd a second subject out of the pool.
  const identityMatch = terms.filter(term => !terms.some(other => other !== term && term.startsWith(other))).flatMap((term) => {
    const expression = ftsTerms.get(term);
    return [`path : ${expression}`, `title : ${expression}`];
  }).join(' OR ');
  const identityLimit = Number(contextSearchRanking.identityCandidatePoolLimit ?? 100);
  const identityCandidates = findWeightedIdentityCandidates(database, identityMatch, identityLimit);
  const candidateIndexes = new Map(candidates.map((item, index) => [
    `${item.recordType}\0${item.recordKey}\0${item.path}`,
    index,
  ]));
  const compactIdentityCandidates = findIdentityCandidates(database, identityMatch, identityLimit);
  for (const identityCandidate of [...identityCandidates, ...compactIdentityCandidates]) {
    const key = `${identityCandidate.recordType}\0${identityCandidate.recordKey}\0${identityCandidate.path}`;
    const existingIndex = candidateIndexes.get(key);
    if (existingIndex === undefined) {
      candidateIndexes.set(key, candidates.length);
      candidates.push(identityCandidate);
    }
  }
  // Require adjacent subject words together so common action words cannot
  // crowd a compound identity out of both broad OR candidate pools.
  // "ISyncStore" is indexed as "ISync Store". Keep the port prefix paired
  // with the next term and recall singular stems for plural query words.
  const pairTerm = (term, port) => {
    const stem = term.endsWith('s') ? englishMorphologicalVariants(term)[0] ?? term : term;
    const literal = stem.replaceAll('"', '""');
    const match = port ? `("${literal}"* OR "i${literal}"*)` : `"${literal}"*`;
    return term.startsWith(stem) ? match : `(${match} OR "${term.replaceAll('"', '""')}"*)`;
  };
  const compoundPairs = directTerms.slice(0, -1).flatMap((term, index) => {
    const next = directTerms[index + 1];
    return term.length >= 3 && next.length >= 3
      ? [`(${pairTerm(term, true)} AND ${pairTerm(next, false)})`] : [];
  }).slice(0, 8);
  if (compoundPairs.length > 0) {
    const compounds = findIdentityCandidates(database, compoundPairs.join(' OR '), identityLimit, true);
    const recalledPaths = new Set(candidates.map(item => String(item.path).replaceAll('\\', '/').toLowerCase()));
    for (const compound of compounds) {
      const path = String(compound.path).replaceAll('\\', '/').toLowerCase();
      if (!recalledPaths.has(path)) {
        recalledPaths.add(path);
        candidates.push(compound);
      }
    }
  }
  // Recall long guides by the literal subject, independently of the broad OR pool.
  const guidanceSubjects = requestsGuidance ? [...new Set([...String(query).matchAll(/\b[A-Z][A-Za-z0-9]{3,}\b/g)]
    .map(match => match[0].toLowerCase()).filter(term => terms.includes(term)))].slice(0, 8) : [];
  // In a mixed incident report, broad OR recall can bury the first symptom.
  // C# bodies contain identifiers, not log text. Require both leading terms
  // and a warning/error logging token in the same indexed source.
  // For a combined intake and delivery incident, match failure evidence from
  // both workers. The first words alone often identify an unrelated HTTP client.
  const workerIncident = !requestsGuidance && !explicitlyRequestsTest &&
    directTerms.some(term => term === 'polling' || term === 'intake') &&
    (directTerms.some(term => term === 'deadletter' || term === 'terminalfailure') ||
      (directTerms.includes('dead') && directTerms.includes('letter')));
  const diagnostic = workerIncident || (!requestsGuidance && !explicitlyRequestsTest && directTerms.length >= 3 &&
    directTerms.slice(0, 2).every(term => /^[a-z]{3,}$/.test(term)) &&
    directTerms.slice(2, 6).some(term => ['paused', 'stalled', 'failed'].includes(term) || term.endsWith('exception')));
  // The component declaration and hundreds of unrelated templates can fill
  // the lexical pool. Use indexed consumer contracts only on explicit requests.
  const consumerLookup = !diagnostic && !requestsGuidance && !explicitlyRequestsTest &&
    ['any', 'frontend'].includes(String(filters.changeType ?? 'Any').toLowerCase()) &&
    boostTerms.some(term => ['consumer', 'consumers', 'usage', 'usages', 'references', 'uses', 'used'].includes(term) || term.startsWith('использу'));
  const consumers = consumerLookup ? directTerms.filter(term => /^[a-z0-9]+component$|^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(term))
    .slice(0, 8) : [];
  const consumerKeys = new Set();
  if (guidanceSubjects.length > 0 || diagnostic || consumers.length) {
    const subjectMatch = consumers.length ? consumers.map(term =>
      term.includes('-') ? `body : "selector ${term}"` : `title : "consumer ${term}"`).join(' OR ') : workerIncident
      ? 'body : ((Intake OR GetUpdates OR "Dead Letter" OR TerminalFailure) AND (LogWarning OR LogError OR LogCritical))'
      : diagnostic
      ? `body : ("${directTerms[0]}" AND "${directTerms[1]}" AND (LogWarning OR LogError OR LogCritical))`
      : guidanceSubjects.map(term => `body : "${term}"*`).join(' AND ');
    const recalled = database.prepare(`
      SELECT context_search.record_type recordType, record_key recordKey, context_search.path, source_path sourcePath,
        category, title, features.layer, features.module, features.role, features.is_test isTest,
        features.extension, bm25(context_search, 0.0, 0.0, 6.0, 0.0, 0.0, 4.0, 1.0) lexicalRank
      FROM context_search
      JOIN context_search_features features ON features.context_rowid = context_search.rowid
      WHERE context_search MATCH ? AND context_search.record_type = ?
        AND (context_search.record_type <> 'query-document' OR (category = 'frontend-contracts' AND title LIKE 'consumer:%'
          AND EXISTS (SELECT 1 FROM json_each(?) target WHERE CASE WHEN instr(target.value, '-') > 0
            THEN instr(body, '"selector":"' || target.value || '"') > 0
            ELSE instr(lower(title), 'consumer:' || target.value || ':') = 1 END)))
      ORDER BY lexicalRank, context_search.path
      LIMIT ?
    `).all(subjectMatch, consumers.length ? 'query-document' : diagnostic ? 'code' : 'agent-guide',
      JSON.stringify(consumers), consumers.length ? candidateLimit : diagnostic ? Math.min(identityLimit, 8) : identityLimit)
      .map(item => consumers.length ? item : diagnostic ? { ...item, diagnosticSubjectMatch: true } : { ...item, guidanceSubjectMatch: true });
    if (consumers.length) for (const item of recalled) consumerKeys.add(item.recordKey);
    const recalledKeys = new Set(recalled.map(item => `${item.recordType}\0${item.recordKey}\0${item.path}`));
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      const item = candidates[index];
      if (recalledKeys.has(`${item.recordType}\0${item.recordKey}\0${item.path}`)) candidates.splice(index, 1);
    }
    candidates.unshift(...recalled);
  }
  const normalizedQueryForRuntime = expandSearchText(query).toLowerCase();
  const runtimeSuffixes = /(^|\s)(?:node|javascript|mjs)(\s|$)/.test(normalizedQueryForRuntime)
    ? ['.mjs', '.js', '.cjs']
    : !explicitlyRequestsMcp && /(^|\s)(?:powershell|pwsh|ps1)(\s|$)/.test(normalizedQueryForRuntime) ? ['.ps1'] : [];
  const runtimeCandidatesToPrepend = [];
  const runtimeCandidateKeys = new Set();
  for (const suffix of runtimeSuffixes) {
    const runtimeCandidates = database.prepare(`
      SELECT context_search.record_type recordType, record_key recordKey, context_search.path, source_path sourcePath,
        category, title, features.layer, features.module, features.role, features.is_test isTest,
        features.extension, 0.0 lexicalRank
      FROM context_search_features features
      CROSS JOIN context_search ON context_search.rowid = features.context_rowid
      WHERE features.extension = ? AND features.path GLOB ?
      ORDER BY features.path, features.context_rowid
    `).all(suffix, `*${suffix}`);
    for (const runtimeCandidate of runtimeCandidates) {
      const key = `${runtimeCandidate.recordType}\0${runtimeCandidate.recordKey}\0${runtimeCandidate.path}`;
      if (runtimeCandidateKeys.has(key)) continue;
      runtimeCandidateKeys.add(key);
      runtimeCandidatesToPrepend.push(runtimeCandidate);
    }
  }
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const item = candidates[index];
    const key = `${item.recordType}\0${item.recordKey}\0${item.path}`;
    if (runtimeCandidateKeys.has(key)) candidates.splice(index, 1);
  }
  candidates.unshift(...runtimeCandidatesToPrepend);
  const normalizedQuery = expandSearchText(query).toLowerCase();
  const moduleTerm = String(filters.module ?? '').toLowerCase();
  const scopePaths = String(filters.path ?? '').split(';').filter(Boolean).map((path) => path.replaceAll('\\', '/').toLowerCase());
  const changeType = String(filters.changeType ?? 'Any').toLowerCase();
  const sourceFiles = explicitSourceFiles(query, changeType, moduleTerm, scopePaths, explicitlyRequestsTest);
  // Route and consumer records can crowd the source out of all OR pools.
  // Recall bounded Angular basenames without treating them as explicit files.
  const canProbeAngular = !scopePaths.length && !moduleTerm && !explicitlyRequestsTest && !requestsGuidance &&
    !negativeRoleGroups.length && ['any', 'frontend'].includes(changeType);
  const frontendProbe = canProbeAngular && directTerms.some(term => ['angular', 'frontend', 'ssr', 'routes'].includes(term));
  const templateProbe = canProbeAngular && boostTerms.some(term => term === 'template' || term === 'html');
  const probes = new Set(sourceFiles);
  if (frontendProbe && !sourceFiles.length) {
    if (directTerms.includes('ssr')) probes.add('server.ts');
    if (directTerms.some(term => ['routes', 'routing', 'service', 'ssr'].includes(term))) {
      for (const term of directTerms.filter(value => /^[a-z]{3,}$/.test(value)).slice(0, 8)) {
        probes.add(term + '.service.ts');
      }
    }
  }
  if (templateProbe && !sourceFiles.length) {
    const names = boostTerms.filter(term => /^[a-z][a-z0-9-]{2,}$/.test(term) && !['template', 'html', 'page'].includes(term));
    for (const name of names.slice(0, 8)) probes.add(name + '.html');
  }
  if (probes.size) {
    // The OR pool may contain only common roles. Probe the indexed path once
    // per requested basename, keeping a second match to detect ambiguity.
    const probe = database.prepare(`
      SELECT context_search.record_type recordType, record_key recordKey, context_search.path, source_path sourcePath,
        category, title, features.layer, features.module, features.role, features.is_test isTest,
        features.extension, 0.0 lexicalRank
      FROM context_search
      JOIN context_search_features features ON features.context_rowid = context_search.rowid
      WHERE context_search MATCH ? AND context_search.record_type = 'code'
        AND ('/' || context_search.path) LIKE '%/' || ?
      ORDER BY context_search.path, context_search.rowid LIMIT 2
    `);
    const keys = new Set(candidates.map(item => item.recordType + '\0' + item.recordKey + '\0' + item.path));
    for (const file of probes) {
      if (!sourceFiles.length && candidates.some(item => item.recordType === 'code' &&
          basename(item.path).toLowerCase() === file)) continue;
      for (const item of probe.all('path : "' + file + '"', file)) {
        const key = item.recordType + '\0' + item.recordKey + '\0' + item.path;
        if (!keys.has(key)) candidates.push(item);
      }
    }
  }
  const browserSpec = directTerms.some(term => ['playwright', 'e2e'].includes(term)) &&
    !directTerms.some(term => ['config', 'configuration', 'fixture', 'fixtures', 'runner', 'setup'].includes(term));
  const stronglyRequestsTest = browserSpec || (explicitlyRequestsTest &&
    (changeType === 'tests' || (changeType === 'frontend' && directTerms.includes('tests')) ||
      /^(?:(?:какие|найти|найди|покажи)\s+тесты|(?:which|what|find|show)\s+tests)(?=\s|$)/iu.test(query.trim())));
  const testSubjectWeights = stronglyRequestsTest ? testIdentityWeights(directTerms,
    candidates.map(item => ({ path: String(item.path ?? ''), identity: expandSearchText(basename(String(item.path ?? '').replaceAll('\\', '/'))).toLowerCase() })),
    contextSearchRanking.directFileNameAffinity ?? {}) : new Map();
  const eligibleTermsForBoost = (boost) => boost.directOnly ? directTerms : boostTerms;
  const boostMatchesQuery = (boost, defaultMinimum = 1) => {
    const eligibleTerms = eligibleTermsForBoost(boost);
    if ((boost.excludedQueryTerms ?? []).some((term) => eligibleTerms.includes(String(term).toLowerCase()))) return false;
    return (boost.queryTerms ?? []).filter((term) => eligibleTerms.includes(String(term).toLowerCase())).length
      >= Number(boost.minimumMatches ?? defaultMinimum);
  };
  const boostMatchesChangeType = (boost) => !(boost.changeTypes?.length)
    || boost.changeTypes.some((candidate) => String(candidate).toLowerCase() === changeType);
  const applicableIdentityBoosts = (contextSearchRanking.identityBoosts ?? [])
    .filter((boost) => !(explicitlyRequestsMcp && boost.id === 'explicit-powershell-file-intent'))
    .filter((boost) => boostMatchesChangeType(boost) && boostMatchesQuery(boost));
  const applicableStructuralRoleBoosts = (contextSearchRanking.structuralRoleBoosts ?? [])
    .filter((boost) => boostMatchesChangeType(boost) && boostMatchesQuery(boost, 0));
  const requestsDomainRole = applicableStructuralRoleBoosts.some(boost =>
    !(boost.queryTerms ?? []).some(term => (contextSearchRanking.genericAffinities?.domainIntentTerms ?? []).includes(term)) &&
    (boost.pathPrefixes ?? []).some(prefix => prefix.replaceAll('\\', '/').toLowerCase().startsWith('fooddiary.domain/')));
  const applicablePathBoosts = (contextSearchRanking.pathBoosts ?? [])
    .filter((boost) => boostMatchesQuery(boost));
  const conversation = contextSearchRanking.conversationalAffinity;
  const conversational = !!conversation && query.trim().split(/\s+/).length >= conversation.minimumWords &&
    (query.includes('?') || /^(?:where|find|locate|which|где|как|какие|найди|нужно|хочу)(?:\s|$)/i.test(query));
  const frontendIntent = conversational && (/frontend|browser|on the client|client.*(?:api|recovery)|клиент|браузер/i.test(query) ||
    (boostTerms.includes('interceptor') && boostTerms.includes('http')));
  const backendIntent = conversational && /backend|сервер/i.test(query);
  const wikiIntent = conversational && boostTerms.some(term => ['wiki', 'вики'].includes(term));
  const subjectWeights = new Map();
  if (conversational) {
    const candidateIdentities = candidates.map(candidate => expandSearchText(basename(candidate.path)).toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, ''));
    for (const term of boostTerms.filter(term => (term.length >= 3 || term === 'ai') && /^[a-z]+$/.test(term) && !conversation.excludedTerms.includes(term))) {
      const count = candidateIdentities.filter(identity => identity.includes(term)).length;
      if (count > 0) subjectWeights.set(term, Math.max(0, conversation.scorePerSubject - conversation.frequencyPenalty * Math.floor(Math.log2(count + 1))));
    }
  }
  const lexicalPathRanks = new Map();
  const directTermVariants = new Map(directTerms.map(term => [term, englishMorphologicalVariants(term)]));
  // Keep literal terms independent. Alternative stems of one word broaden FTS
  // recall, but matching several of them is only one piece of ranking evidence.
  const variantSources = new Map();
  for (const [source, variants] of directTermVariants) {
    for (const variant of variants) {
      if (!directTermVariants.has(variant) && !variantSources.has(variant)) variantSources.set(variant, source);
    }
  }
  const normalizedDirectTerms = directTerms.map(term => term.replaceAll(/[^\p{L}\p{N}]/gu, ''));
  const genericAffinity = contextSearchRanking.genericAffinities ?? {};
  const domainIntent = (genericAffinity.domainIntentTerms ?? [])
    .some(term => boostTerms.includes(String(term).toLowerCase()));
  const adminIntentTerms = contextSearchRanking.adminIntentTerms ?? ['admin', 'administration'];
  const hasAdminIntent = boostTerms.some(term => adminIntentTerms.some(intent => term.startsWith(intent)));
  const requestedRoleTerms = (genericAffinity.roleTerms ?? []).filter(term => {
    const normalizedTerm = String(term).toLowerCase();
    return (!['consumer', 'consumers'].includes(normalizedTerm) || boostTerms.includes('powershell'))
      && boostTerms.includes(normalizedTerm);
  });
  const excludesInfrastructureIntent = (genericAffinity.infrastructureExcludedIntentTerms ?? [])
    .some(term => boostTerms.includes(String(term).toLowerCase()));
  const documentationPenalty = contextSearchRanking.documentationImplementationPenalty ?? {};
  const implementationChangeTypes = (documentationPenalty.changeTypes ?? []).map(value => String(value).toLowerCase());
  const requestsDocumentation = (documentationPenalty.requestTerms ?? [])
    .some(term => boostTerms.includes(String(term).toLowerCase()));
  const penalizeImplementationDocumentation = !requestsDocumentation &&
    (implementationChangeTypes.includes(changeType) || implicitImplementationIntent(changeType, boostTerms, genericAffinity));
  const trimmedQuery = query.trim();
  const requestsDeclaredSymbolIdentity = /^[A-Za-z_$][\w$]*$/.test(trimmedQuery) && /[a-z][A-Z]/.test(trimmedQuery);
  const normalizedSymbolQuery = trimmedQuery.toLowerCase();
  const memberLookup = /^([A-Z][a-zA-Z0-9_]+)(?:\.|\s+)([A-Z][a-zA-Z0-9_]+)(?:\(\))?$/.exec(trimmedQuery);
  let declaringType = memberLookup && /[a-z0-9][A-Z]/.test(memberLookup[1]) ? memberLookup[1] : null;
  const genericIntentCounts = new Map();
  const countGenericIntent = intentTerms => {
    if (!genericIntentCounts.has(intentTerms)) {
      genericIntentCounts.set(intentTerms, (intentTerms ?? [])
        .filter(term => boostTerms.includes(String(term).toLowerCase())).length);
    }
    return genericIntentCounts.get(intentTerms);
  };
  const subjectMatches = new Map();
  const preserveSubjects = !scopePaths.length && !moduleTerm && !negativeRoleGroups.length &&
    !requestsGuidance && !frontendIntent && !wikiIntent && ['any', 'tests'].includes(changeType);
  let named = preserveSubjects && !explicitlyRequestsTest && !conversational && !requestsDocumentation && changeType === 'any'
    ? namedSources(trimmedQuery, candidates) : null;
  if (sourceFiles.length) {
    named ??= new Map();
    const found = new Set();
    for (const item of candidates) {
      if (item.recordType !== 'code' || /(^|\/)(?:tests?|[^/]+\.tests?)(\/|$)/i.test(item.path)) continue;
      const position = sourceFiles.indexOf(basename(item.path).toLowerCase());
      if (position < 0) continue;
      found.add(position);
      named.set(item, { score: 700_000 - 2 * position, reason: explicitSourceReason });
    }
    if (found.size >= 2) declaringType = null;
  }
  const workflow = directTerms.includes('github') &&
    directTerms.some(term => ['actions', 'workflow', 'workflows', 'yml', 'yaml'].includes(term));
  const styles = directTerms.some(term => ['scss', 'css', 'style', 'styles', 'stylesheet', 'padding', 'margin'].includes(term) ||
    term.startsWith('стил') || term.startsWith('отступ'));
  const sourceNames = new Set(trimmedQuery.toLowerCase().split(/[\s,]+/));
  const frontendFiles = ['any', 'tests', 'frontend'].includes(changeType) &&
    !backendIntent && !requestsGuidance && !wikiIntent;
  const template = boostTerms.includes('template') || boostTerms.includes('html');
  const angularView = frontendFiles && !explicitlyRequestsTest && !browserSpec && !styles && !template &&
    changeType !== 'tests' && !requestsDocumentation && !boostTerms.some(term =>
      ['api', 'backend', 'service', 'handler', 'query', 'command', 'session', 'lib', 'model', 'state', 'facade', 'logic', 'логика', 'логики'].includes(term));
  const viewIntent = boostTerms.some(term => ['form', 'component', 'angular'].includes(term));
  const controlTemplate = !styles && !requestsDocumentation && !boostTerms.some(term =>
    ['ts', 'typescript', 'spec', 'scss', 'css', 'styles', 'component', 'facade', 'state', 'service', 'api', 'backend', 'controller', 'handler', 'query', 'command'].includes(term));
  const featureActivation = !explicitlyRequestsTest && !browserSpec && !requestsDocumentation &&
    !requestsGuidance && !wikiIntent && !frontendIntent && ['any', 'backend', 'api'].includes(changeType) &&
    directTerms.some(term => ['rollout', 'pilot', 'enabled', 'enable', 'включается', 'включить', 'пилот'].includes(term));
  const componentNames = new Set(directTerms.filter(term => term.length > 'component'.length && term.endsWith('component')));
  const pairComponents = componentNames.size > 0 && frontendFiles && !explicitlyRequestsTest && !browserSpec &&
    !directTerms.includes('spec') && (!styles || template);
  const facadeIntent = frontendFiles && !explicitlyRequestsTest && !browserSpec &&
    !directTerms.some(term => ['spec', 'template', 'html', 'scss', 'css', 'styles'].includes(term));
  const chartQuery = facadeIntent && preserveSubjects && !requestsDocumentation &&
    directTerms.includes('chart') && directTerms.some(term => term.endsWith('queryhandler'));
  const chartFacades = new Set();
  const namedComponents = new Set();
  const relatedDialogs = new Set();
  const routeTest = explicitlyRequestsTest && boostTerms.some(term => ['app', 'angular', 'frontend'].includes(term)) &&
    boostTerms.some(term => ['route', 'routes', 'routing'].includes(term));
  const subjectTerms = new Set([...directTerms, ...directTerms.filter(term => term.endsWith('s')).flatMap(term => directTermVariants.get(term))]);
  const styleSubjects = styles && !explicitlyRequestsTest && !browserSpec && !requestsDocumentation
    ? new Set([...boostTerms, ...subjectTerms]) : null;
  const readIntent = ['backend', 'any'].includes(changeType) && !explicitlyRequestsTest &&
    !requestsDocumentation && !requestsGuidance && !frontendIntent && !wikiIntent && !negativeRoleGroups.length &&
    ['read', 'get', 'load', 'fetch', 'retrieve'].some(term => subjectTerms.has(term));
  // Expand only compact module roles here. FTS and the leading ranks keep the original query.
  const navigationRoleTerms = new Set(boostTerms);
  if (navigationRoleTerms.has('calculation')) navigationRoleTerms.add('calculator');
  if (navigationRoleTerms.has('get') || navigationRoleTerms.has('request')) navigationRoleTerms.add('query');
  if (['api', 'http', 'endpoint', 'controller'].some(term => navigationRoleTerms.has(term))) {
    for (const term of ['http', 'controller', 'mappings']) navigationRoleTerms.add(term);
  }
  const compoundModules = new Set(candidates.filter(item => /^modules\//i.test(String(item.path).replaceAll('\\', '/'))).map(item => rankingModuleIdentity(item.path))
    .filter(module => module.length >= Number(contextSearchRanking.moduleIdentityMinimumLength ?? 8) && compoundModuleMention(module, directTerms)));
  for (const item of candidates) {
    const path = String(item.path).replaceAll('\\', '/').toLowerCase();
    if (!lexicalPathRanks.has(path)) lexicalPathRanks.set(path, lexicalPathRanks.size);
    // A chart plus an explicitly named query handler can span both layers.
    // Infer a sibling facade only for the handler's own named module.
    if (chartQuery && item.recordType === 'code' && path.startsWith('modules/') && path.endsWith('queryhandler.cs')) {
      const [, owner, layer] = path.split('/', 3);
      if (layer === 'application' && directTerms.includes(owner) && directTerms.includes(basename(path, '.cs'))) {
        chartFacades.add(owner + 'facade');
      }
    }
    // Only the declaration line identifies the component. References in later lines
    // must not make a consumer's template look like the component's own template.
    if (componentNames.size && item.recordType === 'code' && path.endsWith('.ts') && !path.endsWith('.spec.ts')) {
      for (const name of String(item.title).split('\n', 1)[0].split(/\s+/)) {
        if (!name.endsWith('Component')) continue;
        if (componentNames.has(name.toLowerCase())) namedComponents.add(path);
        else if (name.endsWith('DialogComponent') &&
                 componentNames.has(name.slice(0, -'DialogComponent'.length).toLowerCase() + 'drawercomponent')) {
          relatedDialogs.add(path);
        }
      }
    }
  }
  const ranked = candidates.map((item) => {
    const path = String(item.path ?? '').replaceAll('\\', '/');
    const normalizedPath = path.toLowerCase();
    const selectorPaths = rankingPathIdentities(path).filter(selectorPath =>
      selectorPath === normalizedPath || domainIntent || requestsDomainRole || !selectorPath.startsWith('fooddiary.domain/'));
    const isTest = /(^|\/)(?:tests?|[^/]+\.tests?)(\/|$)|\.(?:spec|test)\.(?:ts|js|mjs|cjs)$|(^|\/)test_\w+\.py$/i.test(path);
    const fileName = basename(path);
    const isExplicitTestCandidate = isTest ||
      (/^test[-_.]?/i.test(fileName) && /\.(?:cs|ps1|ts|js|mjs|cjs)$/i.test(fileName));
    const normalizedTitle = expandSearchText(item.title).toLowerCase();
    const reasons = ['SQLite FTS5 lexical match'];
    let score = candidateLimit - lexicalPathRanks.get(normalizedPath);
    if (item.recordType === 'query-document' && consumerKeys.has(item.recordKey)) {
      const stem = fileName.toLowerCase().split('.')[0].split('-');
      score += 1400 + (stem.length > 1 && stem.every(term => boostTerms.includes(term)) ? 400 + Math.min(stem.length, 4) * 100 : 0);
      reasons.push('indexed component consumer');
    }
    if (normalizedPath.includes(normalizedQuery) || normalizedTitle.includes(normalizedQuery)) {
      score += 80;
      reasons.push('exact normalized query match');
    }
    if (moduleTerm && normalizedPath.includes(moduleTerm)) {
      score += 50;
      reasons.push(`module ${filters.module}`);
    }
    if (scopePaths.some((scope) => normalizedPath === scope || normalizedPath.startsWith(`${scope}/`) || scope.startsWith(`${normalizedPath}/`))) {
      score += 70;
      reasons.push('planned scope affinity');
    }
    const affinity = contextSearchRanking.pathTermAffinity ?? {};
    const searchablePath = expandSearchText(path).toLowerCase();
    const searchableIdentity = `${searchablePath} ${normalizedTitle}`;
    const searchableFileIdentity = expandSearchText(basename(path)).toLowerCase();
    const fileIdentityWords = new Set(searchableFileIdentity.match(/[\p{L}\p{N}]+/gu) ?? []);
    // Prefer the requested executable artifact to helpers mentioning it.
    // File words disambiguate specs and workflows in the same directory.
    if (item.recordType === 'code') {
      if (item.diagnosticSubjectMatch && !isTest &&
          (!workerIncident || directTerms.some(term => term.length >= 4 && fileIdentityWords.has(term)))) {
        score += workerIncident ? 1200 : 500;
        reasons.push('diagnostic subjects with logging evidence');
      }
      const e2eSpec = browserSpec && normalizedPath.includes('/e2e/') && normalizedPath.endsWith('.spec.ts');
      if (e2eSpec ||
        (workflow && normalizedPath.startsWith('.github/workflows/')) ||
        (directTerms.includes('dockerfile') && normalizedPath.endsWith('/dockerfile'))) {
        const hits = boostTerms.filter(term => term.length >= 3 && !term.includes('-') && fileIdentityWords.has(term)).length;
        if (!e2eSpec || hits) {
          score += 500 + 150 * Math.min(hits, 3);
          reasons.push('requested artifact kind');
        }
      }
      if (normalizedPath.endsWith('.py') && !isTest) {
        const words = fileName.slice(0, -3).toLowerCase().split('_');
        if (words.length > 1 && words.every(term => boostTerms.includes(term))) {
          if (!explicitlyRequestsTest) {
            score += 500;
            reasons.push('complete script identity');
          } else if (preserveSubjects && !requestsDocumentation) {
            subjectMatches.set(path, 10);
          }
        }
      }
      // Match the complete feature name before choosing a component's source, template, styles or tests.
      if (frontendFiles && normalizedPath.startsWith('fooddiary.web.client/') && /\.(?:ts|html|scss|css)$/.test(normalizedPath)) {
        const stem = fileName.toLowerCase().replace(/(?:\.spec)?\.(?:ts|html|scss|css)$/, '');
        const spec = normalizedPath.endsWith('.spec.ts');
        const stylesheet = normalizedPath.endsWith('.scss') || normalizedPath.endsWith('.css');
        const partialStyle = stylesheet && stem.startsWith('_');
        const words = (partialStyle ? stem.slice(1) : stem).split(/[-.]/);
        const view = ['card', 'page', 'form', 'component'].includes(words.at(-1));
        const control = controlTemplate && normalizedPath.endsWith('.html') && words.length >= 3 &&
          ['bar', 'button', 'input'].includes(words.at(-1));
        const translated = !spec && (template || control || stylesheet || (view && words.length >= 3));
        const complete = words.every(word => (translated ? boostTerms : directTerms).includes(word));
        const source = stylesheet || normalizedPath.endsWith('.html') ? normalizedPath.slice(0, normalizedPath.lastIndexOf('.')) + '.ts' : normalizedPath;
        const relatedDialog = !namedComponents.size && relatedDialogs.has(source);
        const featurePage = stylesheet && !partialStyle && words.at(-1) === 'page' && words.length > 1 &&
          words.slice(0, -1).every(word => styleSubjects?.has(word)) &&
          normalizedPath.includes('/features/' + words.slice(0, -1).join('-') + '/') &&
          normalizedPath.endsWith('/' + stem + '/' + stem + '.scss');
        if (!spec && !explicitlyRequestsTest && !browserSpec && !styles && !template && !requestsDocumentation && !directTerms.includes('backend') &&
            !scopePaths.length && !moduleTerm && !negativeRoleGroups.length && normalizedPath.endsWith('.ts')) {
          const service = words.length === 2 && words[1] === 'service' && sourceNames.has(words[0]);
          const facade = words.at(-1) === 'facade' && words.length > 1 && directTerms.includes(words.slice(0, -1).join(''));
          if (directTerms.includes('ssr') && normalizedPath.endsWith('/src/server.ts')) {
            subjectMatches.set(path, 12);
          } else if (service && directTerms.includes('service') && frontendProbe) {
            score += 200;
            reasons.push('complete Angular service name');
          } else if (facade || (service && (frontendProbe || directTerms.some(term => term.endsWith('facade'))))) {
            subjectMatches.set(path, 10);
          }
        }
        if (spec && (sourceNames.has(fileName.toLowerCase()) ||
            (explicitlyRequestsTest && !browserSpec && words.length > 1 && complete) ||
            (routeTest && stem.endsWith('.routes.integration') && (boostTerms.includes('integration') || complete)))) {
          score += 700;
          reasons.push('named frontend test');
        } else if (stylesheet && !isTest && !explicitlyRequestsTest && !browserSpec && !requestsDocumentation &&
                   ((styles && complete && words.length > 1) || (namedComponents.has(source) && (styles || !template)) ||
                     (featurePage && !namedComponents.size && !template))) {
          score += styles ? (complete || namedComponents.has(source) ? 1200 : 850) : 160;
          reasons.push('named component styles');
        } else if (stylesheet && !isTest && !partialStyle && styleSubjects &&
                   relatedComponentStyle(normalizedPath, words, view, styleSubjects, namedComponents)) {
          score += view ? 550 : 500;
          reasons.push('related component styles');
        } else if (pairComponents && !isTest && normalizedPath.endsWith('.html') &&
                   (namedComponents.has(source) || relatedDialog)) {
          score += template ? 1200 : 250;
          reasons.push(relatedDialog ? 'related dialog template' : 'named component template');
        } else if (pairComponents && !isTest && !stylesheet && relatedDialog) {
          score += 500;
          reasons.push('related dialog source');
        } else if (!isTest && !explicitlyRequestsTest && !browserSpec && complete &&
            (control || (template && normalizedPath.endsWith('.html')) ||
             (!template && !styles && view && words.length > 1 && normalizedPath.endsWith('.ts') &&
              !normalizedPath.endsWith('.d.ts')))) {
          score += 500;
          reasons.push('named frontend view');
        }
      }
      if (normalizedPath.endsWith('.ts') && !isTest && !browserSpec) {
        const facade = facadeIntent && normalizedPath.endsWith('.facade.ts')
          ? fileName.slice(0, -3).toLowerCase().replace(/[.-]/g, '') : '';
        const declared = facade && String(item.title).split('\n', 1)[0].toLowerCase().split(/\s+/).includes(facade);
        const explicit = sourceNames.has(fileName.toLowerCase()) || namedComponents.has(normalizedPath) ||
          (declared && directTerms.includes(facade));
        if (explicit) {
          score += 700;
          reasons.push('named TypeScript source');
        } else if (declared && chartFacades.has(facade)) {
          score += 1000;
          reasons.push('chart facade in named query module');
        } else if (angularView && !namedComponents.size && !relatedDialogs.size && normalizedPath.includes('/components/')) {
          const stem = fileName.slice(0, -3).toLowerCase();
          if (normalizedPath.endsWith('/' + stem + '/' + stem + '.ts') && stem.split('-').every(term => boostTerms.includes(term)) &&
              (viewIntent || (stem.includes('-') && boostTerms.some(term => normalizedPath.includes('/features/' + term + '/'))))) {
            score += 500;
            reasons.push('named component directory');
          }
        }
      }
    }
    const applicationRole = applicationRoleIdentity(path);
    const searchableFileRoleIdentity = `${searchableFileIdentity} ${applicationRole}`;
    const topLevelModuleIdentity = rankingModuleIdentity(path);
    const moduleIdentityMinimumLength = Number(contextSearchRanking.moduleIdentityMinimumLength ?? 8);
    const moduleIdentityLeadingTermCount = Number(contextSearchRanking.moduleIdentityLeadingTermCount ?? 1);
    const moduleIdentityTermCount = changeType === 'frontend' && !normalizedPath.startsWith('fooddiary.web.client/')
      ? moduleIdentityLeadingTermCount : Number(contextSearchRanking.moduleIdentityAffinityLeadingTermCount ?? moduleIdentityLeadingTermCount);
    const leadingDirectTerms = normalizedDirectTerms.slice(0, moduleIdentityTermCount);
    const namedRegistration = !isTest && changeType !== 'frontend'
      && directTerms.includes('dependency') && directTerms.includes('injection')
      && /(?:registration|dependencyinjection|servicecollectionextensions)\.cs$/i.test(path)
      && topLevelModuleIdentity.length >= 3 && normalizedDirectTerms.includes(topLevelModuleIdentity);
    if (namedRegistration || compoundModules.has(topLevelModuleIdentity) || (compoundModules.size === 0 &&
        topLevelModuleIdentity.length >= moduleIdentityMinimumLength && leadingDirectTerms.includes(topLevelModuleIdentity))) {
      score += Number(contextSearchRanking.moduleIdentityScore ?? 0);
      reasons.push(`exact module identity ${topLevelModuleIdentity}`);
    }
    const identityMatches = terms.filter(term =>
      term.length >= Number(affinity.minimumTermLength ?? 3) && searchableIdentity.includes(term));
    const matchedSources = new Set();
    const pathMatches = identityMatches.filter(term => {
      const source = variantSources.get(term);
      if (!source) return true;
      if (matchedSources.has(source)) return false;
      matchedSources.add(source);
      return true;
    });
    const adminPenaltyExemptionMatches = Number(
      contextSearchRanking.unrequestedAdminPenaltyExemptionMatches ?? Number.MAX_SAFE_INTEGER);
    if (normalizedPath.includes('admin') && !hasAdminIntent
      && identityMatches.length < adminPenaltyExemptionMatches) {
      score -= Number(contextSearchRanking.unrequestedAdminPenalty ?? 0);
      reasons.push('admin candidate penalty without admin intent');
    }
    let matchedRankingPolicy = false;
    const identityScore = Math.min(
      pathMatches.length * Number(affinity.scorePerMatch ?? 0),
      Number(affinity.maximumScore ?? 0));
    if (identityScore > 0) {
      score += identityScore;
      reasons.push(`path/title affinity ${pathMatches.join(', ')}`);
    }
    const directFileNameAffinity = contextSearchRanking.directFileNameAffinity ?? {};
    if (conversational) {
      const subjectIdentity = searchableFileIdentity.replaceAll(/[^\p{L}\p{N}]/gu, '');
      const subjectScore = Math.min(conversation.maximumSubjectScore, [...subjectWeights].filter(([term]) => subjectIdentity.includes(term)).reduce((sum, [,weight]) => sum + weight, 0));
      score += subjectScore;
      if (subjectScore > 0) reasons.push('conversational subject identity affinity');
      const frontendSource = normalizedPath.startsWith('fooddiary.web.client/');
      if (!wikiIntent && frontendIntent && frontendSource) { score += conversation.layerScore; reasons.push('requested frontend source'); }
      if (!wikiIntent && frontendIntent && !backendIntent && frontendSource && boostTerms.some(term => ['request','requests','api','http'].includes(term)) &&
          /\.(?:service|interceptor)\.ts$/.test(normalizedPath)) { score += conversation.layerScore; reasons.push('requested frontend transport implementation'); }
      if (!wikiIntent && backendIntent && !frontendIntent && frontendSource) { score -= conversation.layerScore; reasons.push('backend intent excludes frontend source'); }
      if (!isTest && !isExplicitTestCandidate && !wikiIntent && !frontendIntent && (backendIntent || boostTerms.some(term => ['query','command'].includes(term))) && searchableFileIdentity.includes('handler') &&
          !boostTerms.some(term => ['validator','repository','controller','domain','entity'].includes(term))) { score += conversation.roleScore; reasons.push('application flow handler'); }
      if (wikiIntent && normalizedPath.startsWith('.llm-wiki/tools/')) {
        score += isExplicitTestCandidate ? -conversation.layerScore : conversation.roleScore;
        reasons.push('wiki capability tool role');
      }
    }
    const directFileNameMatches = directTerms.filter((term) =>
      directIdentifierTermMatchesMinimum(term, Number(directFileNameAffinity.minimumTermLength ?? 3))
      && (searchableFileIdentity.includes(term) ||
        directTermVariants.get(term).some(variant => fileIdentityWords.has(variant))));
    const directFileNameScore = Math.min(
      directFileNameMatches.length * Number(directFileNameAffinity.scorePerMatch ?? 0),
      Number(directFileNameAffinity.maximumScore ?? 0));
    if (directFileNameScore > 0) {
      score += directFileNameScore;
      reasons.push(`direct file-name affinity ${directFileNameMatches.join(', ')}`);
    }
    const explicitRoleMatches = requestedRoleTerms.filter(term => fileIdentityWords.has(String(term).toLowerCase()));
    const explicitRoleScore = Math.min(
      explicitRoleMatches.reduce((total, term) => total + Number(
        genericAffinity.roleScoreOverrides?.[term] ?? genericAffinity.roleScorePerMatch ?? 0), 0),
      Number(genericAffinity.maximumRoleScore ?? Number.MAX_SAFE_INTEGER));
    if (explicitRoleScore > 0) {
      score += explicitRoleScore;
      reasons.push(`generic file-role affinity ${explicitRoleMatches.join(', ')}`);
    }
    const applyGenericPathAffinity = (id, intentTerms, pathValues, value, suffix = false, minimumMatches = 1) => {
      const intentMatchCount = countGenericIntent(intentTerms);
      const intentMatched = intentMatchCount >= Number(minimumMatches ?? 1);
      const pathMatched = (pathValues ?? []).some((candidate) => suffix
        ? normalizedPath.endsWith(String(candidate).toLowerCase())
        : selectorPaths.some((selectorPath) => selectorPath.includes(String(candidate).replaceAll('\\', '/').toLowerCase())));
      if (!intentMatched || !pathMatched || Number(value ?? 0) === 0) return;
      score += Number(value);
      reasons.push(`generic ${id} affinity`);
    };
    if (changeType !== 'database') {
      applyGenericPathAffinity('domain-layer', genericAffinity.domainIntentTerms,
        genericAffinity.domainPathPrefixes, genericAffinity.domainScore);
    }
    applyGenericPathAffinity('api-layer', genericAffinity.apiIntentTerms,
      genericAffinity.apiPathFragments, genericAffinity.apiScore);
    applyGenericPathAffinity('database-layer', genericAffinity.databaseIntentTerms,
      genericAffinity.databasePathFragments, genericAffinity.databaseScore);
    const applyChangeTypePathAffinity = (id, expectedType, pathValues, value) => {
      if (changeType !== expectedType || !(pathValues ?? []).some((candidate) =>
        selectorPaths.some((selectorPath) => selectorPath.includes(String(candidate).replaceAll('\\', '/').toLowerCase())))) return;
      score += Number(value ?? 0);
      reasons.push(`generic ${id} affinity`);
    };
    applyChangeTypePathAffinity('api-change-type', 'api', genericAffinity.apiPathFragments, genericAffinity.apiScore);
    applyChangeTypePathAffinity('database-change-type', 'database', genericAffinity.databasePathFragments, genericAffinity.databaseScore);
    applyGenericPathAffinity('admin-scope', genericAffinity.adminIntentTerms,
      genericAffinity.adminPathFragments, genericAffinity.adminScore);
    applyGenericPathAffinity('integration-layer', genericAffinity.integrationIntentTerms,
      genericAffinity.integrationPathPrefixes, genericAffinity.integrationScore);
    const excludesInfrastructureAffinity = excludesInfrastructureIntent ||
      // Moving a provider under its owner must not add a second layer bonus.
      (normalizedPath.startsWith('modules/') && selectorPaths.some(path => path.startsWith('fooddiary.integrations/')));
    if (!excludesInfrastructureAffinity) {
      applyGenericPathAffinity('infrastructure-layer', genericAffinity.infrastructureIntentTerms,
        genericAffinity.infrastructurePathFragments, genericAffinity.infrastructureScore, false,
        genericAffinity.infrastructureMinimumMatches);
    }
    applyGenericPathAffinity('node-runtime', genericAffinity.nodeIntentTerms,
      genericAffinity.nodePathSuffixes, genericAffinity.nodeScore, true);
    if (!explicitlyRequestsMcp) {
      applyGenericPathAffinity('powershell-runtime', genericAffinity.powershellIntentTerms,
        genericAffinity.powershellPathSuffixes, genericAffinity.powershellScore, true);
    }
    if (!['frontend', 'tests'].includes(changeType) && !boostTerms.includes('how') && !explicitlyRequestsMcp) {
      applyGenericPathAffinity('wiki-tooling', genericAffinity.wikiToolIntentTerms,
        genericAffinity.wikiToolPathPrefixes, genericAffinity.wikiToolScore);
    }
    if (isExplicitTestCandidate && stronglyRequestsTest) {
      const subjectScore = Math.min(directFileNameMatches.reduce((total, term) => total + (testSubjectWeights.get(term) ?? 0), 0),
        Number(directFileNameAffinity.maximumScore ?? 0));
      score += subjectScore;
      if (subjectScore > 0) reasons.push(`direct test-subject specificity ${subjectScore}`);
      const explicitTestAffinity = contextSearchRanking.explicitTestAffinity ?? {};
      const explicitTestScore = Math.min(
        identityMatches.length * Number(explicitTestAffinity.scorePerMatch ?? 0),
        Number(explicitTestAffinity.maximumScore ?? 0));
      score += explicitTestScore;
      if (explicitTestScore > 0) reasons.push(`explicit test behavior affinity ${identityMatches.length} terms`);
    }
    if (!isExplicitTestCandidate && stronglyRequestsTest) {
      score -= Number(contextSearchRanking.explicitTestAffinity?.nonTestPenalty ?? 0);
      reasons.push('production candidate penalty for explicit test intent');
    }
    for (const boost of applicableIdentityBoosts) {
      if (changeType === 'tests' && isTest && !String(boost.id ?? '').toLowerCase().includes('test')) continue;
      const eligibleIdentity = boost.identityScope === 'file'
        ? searchableFileRoleIdentity
        : boost.identityScope === 'identity' ? searchableIdentity : searchablePath;
      const identityMatchesBoost = (boost.identityTerms ?? []).filter((term) =>
        eligibleIdentity.includes(String(term).toLowerCase()));
      if (identityMatchesBoost.length >= Number(boost.minimumIdentityMatches ?? 1)) {
        score += Number(boost.score ?? 0);
        matchedRankingPolicy ||= boost.identityScope === 'file';
        reasons.push(`ranking policy ${boost.id}`);
      }
    }
    for (const boost of applicableStructuralRoleBoosts) {
      if (boost.excludeTests === true && isTest) continue;
      if (boost.recordTypes?.length
        && !boost.recordTypes.some((candidate) => String(candidate).toLowerCase() === String(item.recordType ?? '').toLowerCase())) continue;
      if (boost.pathPrefixes?.length
        && !boost.pathPrefixes.some((prefix) => selectorPaths.some((selectorPath) => selectorPath.startsWith(String(prefix).replaceAll('\\', '/').toLowerCase())))) continue;
      if (boost.excludedPathPrefixes?.length
        && boost.excludedPathPrefixes.some((prefix) => selectorPaths.some((selectorPath) => selectorPath.startsWith(String(prefix).replaceAll('\\', '/').toLowerCase())))) continue;
      if (boost.pathSuffixes?.length
        && !boost.pathSuffixes.some((suffix) => normalizedPath.endsWith(String(suffix).toLowerCase()))) continue;
      const eligibleIdentity = boost.identityScope === 'file'
        ? searchableFileRoleIdentity
        : boost.identityScope === 'identity' ? searchableIdentity : searchablePath;
      const candidateMatches = (boost.candidateTerms ?? []).filter((term) =>
        eligibleIdentity.includes(String(term).toLowerCase()));
      const minimumAffinityTermLength = Number(boost.minimumAffinityTermLength ?? affinity.minimumTermLength ?? 3);
      const affinityQueryTerms = boost.affinityDirectOnly === false ? boostTerms : directTerms;
      const queryIdentityMatches = affinityQueryTerms.filter((term) =>
        term.length >= minimumAffinityTermLength && eligibleIdentity.includes(term));
      if (candidateMatches.length < Number(boost.minimumCandidateMatches ?? 0)
        || queryIdentityMatches.length < Number(boost.minimumQueryIdentityMatches ?? 0)) continue;
      const variableScore = Math.min(
        queryIdentityMatches.length * Number(boost.scorePerQueryIdentityMatch ?? 0),
        Number(boost.maximumQueryIdentityScore ?? Number.MAX_SAFE_INTEGER));
      score += Number(boost.score ?? 0) + variableScore;
      matchedRankingPolicy = true;
      reasons.push(`structural role ${boost.id} (${queryIdentityMatches.join(', ')})`);
    }
    for (const boost of applicablePathBoosts) {
      const matchesPath = (boost.pathPrefixes ?? []).some((pathPrefix) =>
        selectorPaths.some((selectorPath) => selectorPath.startsWith(String(pathPrefix).replaceAll('\\', '/').toLowerCase())));
      if (matchesPath) {
        score += Number(boost.score ?? 0);
        matchedRankingPolicy = true;
        reasons.push(`ranking policy ${boost.id}`);
      }
    }
    if (matchedRankingPolicy) {
      const roleAffinity = contextSearchRanking.matchedPolicyFileNameAffinity ?? {};
      const fileNameMatches = boostTerms.filter((term) =>
        term.length >= Number(roleAffinity.minimumTermLength ?? 3) && searchableFileRoleIdentity.includes(term));
      const roleAffinityScore = Math.min(
        fileNameMatches.length * Number(roleAffinity.scorePerMatch ?? 0),
        Number(roleAffinity.maximumScore ?? 0));
      if (roleAffinityScore > 0) {
        score += roleAffinityScore;
        reasons.push(`matched-role file-name affinity ${fileNameMatches.join(', ')}`);
      }
    }
    // A rollout question can name the feature without spelling out its Options suffix.
    // Require the full subject before preferring a configuration class.
    if (featureActivation && !isTest && normalizedPath.endsWith('options.cs') &&
        fullyNamedRole(path, [...boostTerms, 'options'], [])) {
      score += 500;
      reasons.push('named feature activation options');
    }
    if (preserveSubjects && isTest === stronglyRequestsTest && normalizedPath.endsWith('.cs') &&
        (isTest || directFileNameMatches.length >= 2 || boostTerms.includes(topLevelModuleIdentity))) {
      const port = /\/I[A-Z][^/]*\.cs$/.test(path);
      const words = (basename(path).slice(0, -3).replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
        .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !['test', 'tests'].includes(word));
      if (port && words.length) words[0] = words[0].slice(1);
      // Unit and integration suites can share the same subject in different projects.
      const subjectWords = isTest ? words.filter(word => word !== 'integration') : words;
      if (subjectWords.length >= 2 && ((isTest && subjectWords.every(word => boostTerms.includes(word))) ||
          (words[0] === topLevelModuleIdentity && boostTerms.includes(topLevelModuleIdentity) &&
           words.every(word => navigationRoleTerms.has(word))))) {
        subjectMatches.set(path, subjectWords.length * 2 + 1);
      }
      const hits = words.filter(word => subjectTerms.has(word) ||
        (port && boostTerms.includes(word) && directTerms.some(term => term.length >= 4 && word.startsWith(term)))).length;
      const namedModule = subjectTerms.has(topLevelModuleIdentity) && words.length &&
        (words[0] === topLevelModuleIdentity || words[0] + 's' === topLevelModuleIdentity);
      if (directFileNameMatches.length >= 2 && hits >= 2 && (hits === words.length || (hits + 1 === words.length &&
          (namedModule || path.startsWith('Shared/'))))) {
        subjectMatches.set(path, hits * 2 + (hits === words.length ? 1 : 0));
      }
    }
    // The test lane keeps the first six results. Reserve its existing tail for
    // named production sources and a module's actual operation, not every DTO
    // sharing the same module prefix. Preserve a service test naming the operation.
    if (preserveSubjects && !requestsDocumentation && normalizedPath.endsWith('.cs')) {
      const stem = fileName.slice(0, -3).toLowerCase();
      const owner = compoundModules.has(topLevelModuleIdentity) || directTerms.includes(topLevelModuleIdentity);
      if (explicitlyRequestsTest && !isTest && sourceNames.has(stem) && /[a-z0-9][A-Z]/.test(fileName)) {
        subjectMatches.set(path, 20);
      } else if (owner && !isTest && applicationRole && stem !== 'get' + topLevelModuleIdentity + 'queryhandler' &&
                 namedQuerySubject(path, subjectTerms)) {
        subjectMatches.set(path, 14);
      } else if (owner && explicitlyRequestsTest && stem === topLevelModuleIdentity + 'controller') {
        subjectMatches.set(path, 11);
      } else if (owner && explicitlyRequestsTest && isTest && stem === topLevelModuleIdentity + 'servicetests' &&
                 directTerms.some(term => term.length >= 4 && !stem.includes(term) && normalizedTitle.includes(term))) {
        subjectMatches.set(path, 13);
      } else if (!isTest && !explicitlyRequestsTest && normalizedPath.includes('/application/services/') &&
                 stem.endsWith('er') && stem.length >= 8 && namedServiceAction(path, subjectTerms, boostTerms)) {
        subjectMatches.set(path, 12);
      }
      if (workerIncident && owner && !isTest && stem.endsWith('diagnostics') &&
          directFileNameMatches.length >= 2) subjectMatches.set(path, 15);
    }
    if (conversational && matchedRankingPolicy && explicitRoleMatches.length &&
        fullyNamedRole(path, directTerms, contextSearchRanking.stopTerms)) {
      score += conversation.roleScore;
      reasons.push('fully named conversational role');
    }
    if (readIntent && !isTest && applicationRole && completeReadSubject(path, subjectTerms)) {
      score += Number(directFileNameAffinity.scorePerMatch ?? 0);
      reasons.push('complete query subject');
    } else if (!matchedRankingPolicy && completeFileIdentityMatches(path, boostTerms)) {
      score += Number(directFileNameAffinity.scorePerMatch ?? 0);
      reasons.push('complete compound file identity');
    }
    const negatedRolePolicy = contextSearchRanking.negatedRolePenalty ?? {};
    for (const negativeRoleGroup of negativeRoleGroups) {
      const matchedNegativeRoles = negativeRoleGroup.filter((term) => searchableFileIdentity.includes(term));
      const requiredMatches = Math.min(2, negativeRoleGroup.length);
      if (matchedNegativeRoles.length < requiredMatches) continue;
      const penalty = Math.min(
        matchedNegativeRoles.length * Number(negatedRolePolicy.scorePerMatch ?? 0),
        Number(negatedRolePolicy.maximumScorePerPhrase ?? Number.MAX_SAFE_INTEGER));
      score -= penalty;
      reasons.push(`negated role penalty ${matchedNegativeRoles.join(', ')}`);
    }
    if (isExplicitTestCandidate && changeType !== 'tests' && !stronglyRequestsTest) {
      score -= Number(contextSearchRanking.nonTestPenalty ?? 25);
      reasons.push('test candidate ranked after production');
    }
    const isFrontendPath = normalizedPath.startsWith('fooddiary.web.client/');
    const isCode = item.recordType === 'code';
    const isImplementation = isCode || (item.recordType === 'query-document' && /\.(?:cs|ts|js|mjs|cjs)$/i.test(path));
    if (isImplementation && changeType === 'frontend' && !isFrontendPath) {
      score -= Number(contextSearchRanking.crossLayerPenalty ?? 0);
      reasons.push('backend candidate penalty for frontend intent');
    } else if (isFrontendPath && ['api', 'backend', 'database'].includes(changeType)) {
      score -= Number(contextSearchRanking.crossLayerPenalty ?? 0);
      reasons.push('frontend candidate penalty for backend intent');
    }
    const isDocumentationCandidate = ['agent-guide', 'documentation', 'wiki-page'].includes(
      String(item.recordType ?? '').toLowerCase())
      || /(^|\/)AGENTS\.md$/i.test(path)
      || /^docs\/.+\.md$/i.test(path);
    if (isDocumentationCandidate && penalizeImplementationDocumentation) {
      score -= Number(documentationPenalty.score ?? 0);
      reasons.push('documentation candidate penalty for implementation intent');
    }
    const moduleEntryPoint = isModuleEntryPointQuery(path, changeType, directTerms, boostTerms, contextSearchRanking);
    const requestsAbstraction = moduleEntryPoint || terms.some((term) => ['interface', 'contract', 'abstraction'].includes(term));
    if (moduleEntryPoint) reasons.push('module entry-point abstraction penalty waived');
    if (!requestsAbstraction && selectorPaths.some((selectorPath) => selectorPath.startsWith('fooddiary.application.abstractions/'))) {
      score -= Number(contextSearchRanking.applicationAbstractionPenalty ?? 0);
    }
    if (!requestsAbstraction && /\/I[A-Z][^/]*\.cs$/.test(path)) {
      score -= Number(contextSearchRanking.interfacePathPenalty ?? 0);
    }
    const companionPenaltyExemptionMatches = Number(
      directFileNameAffinity.companionPenaltyExemptionMatches ?? Number.MAX_SAFE_INTEGER);
    if (changeType !== 'tests' && /\.[^./]+\.cs$/i.test(path)
      && directFileNameMatches.length < companionPenaltyExemptionMatches) {
      score -= Number(contextSearchRanking.companionFilePenalty ?? 0);
      reasons.push('companion file ranked after primary declaration');
    }
    if (isCode) score += 20;
    if (item.recordType === 'agent-guide') {
      score += requestsGuidance ? Number(contextSearchRanking.agentGuideBoost ?? 15) : -Number(contextSearchRanking.agentGuideBoost ?? 15);
      reasons.push(requestsGuidance ? 'agent guide affinity' : 'agent guide penalty for code intent');
      if (item.guidanceSubjectMatch) {
        score += Number(contextSearchRanking.guidanceSubjectBoost ?? 0);
        reasons.push('requested guidance with literal subject');
      }
    }
    const namedSource = named?.get(item);
    if (namedSource) {
      score = namedSource.score;
      reasons.push(namedSource.reason);
    }
    if (item.recordType === 'code' && requestsDeclaredSymbolIdentity &&
        String(item.title).split('\n')[0].split(/\s+/).some(symbol => symbol.toLowerCase() === normalizedSymbolQuery)) {
      score = 900_000;
      reasons.push('exact declared symbol identity');
    }
    if (declaringType && item.recordType === 'code' && exactFileIdentity(path, declaringType)) {
      const declared = String(item.title).split('\n')[0].split(/\s+/).includes(memberLookup[2]);
      score = declared ? 850_000 : 800_000;
      reasons.push(declared ? 'file and declared member' : 'file in member lookup');
    }
    if (exactFileIdentity(path, query)) {
      score = 1_000_000;
      reasons.push('exact file identity');
    }
    return { ...item, score, lexicalRank: Math.round(item.lexicalRank * 1_000_000) / 1_000_000, reasons };
  }).sort((left, right) => right.score - left.score || left.lexicalRank - right.lexicalRank || left.path.localeCompare(right.path));
  const records = [];
  const seenPaths = new Set();
  for (const item of ranked) {
    const identity = item.path || `${item.recordType}:${item.recordKey}`;
    if (seenPaths.has(identity)) continue;
    seenPaths.add(identity);
    records.push({ ...item, rank: records.length + 1 });
  }
  const pathMatchesScope = (path, scope) => {
    const normalizedPath = String(path ?? '').replaceAll('\\', '/').toLowerCase();
    return normalizedPath === scope || normalizedPath.startsWith(`${scope}/`) || scope.startsWith(`${normalizedPath}/`);
  };
  const selectedRecords = records.slice(0, limit);
  const isListedSource = item => item.recordType === 'code' && item.reasons.includes(explicitSourceReason);
  // Preserve the initial six navigation results, reserving at most four
  // places in the first ten for directly named file subjects.
  if (selectedRecords.length >= 10 && records.length > 10 && subjectMatches.size) {
    const subjects = records.filter(item => subjectMatches.has(item.path))
      .sort((left, right) => subjectMatches.get(right.path) - subjectMatches.get(left.path)).slice(0, 4);
    for (const item of subjects.toReversed()) {
      const index = selectedRecords.indexOf(item);
      if (index >= 0 && index < 10) continue;
      let slot = 9;
      while (slot >= 6 && (exactFileIdentity(selectedRecords[slot].path, query) ||
          isListedSource(selectedRecords[slot]) ||
          subjects.some(subject => subject.path === selectedRecords[slot].path))) slot--;
      if (slot < 6) break;
      if (index >= 0) selectedRecords.splice(index, 1);
      selectedRecords.splice(10, 0, selectedRecords[slot]);
      selectedRecords[slot] = { ...item, reasons: [...item.reasons, 'direct subject coverage'] };
      if (selectedRecords.length > limit) selectedRecords.pop();
    }
  }
  if (limit >= scopePaths.length) {
    for (const scope of scopePaths) {
      if (selectedRecords.some((item) => pathMatchesScope(item.path, scope))) continue;
      const scopedCandidate = records.find((item) => pathMatchesScope(item.path, scope));
      if (!scopedCandidate || selectedRecords.includes(scopedCandidate)) continue;
      let replacementIndex = -1;
      for (let index = selectedRecords.length - 1; index >= 0; index -= 1) {
        const current = selectedRecords[index];
        const isOnlyRepresentative = scopePaths.some((candidateScope) =>
          pathMatchesScope(current.path, candidateScope)
          && selectedRecords.filter((item) => pathMatchesScope(item.path, candidateScope)).length === 1);
        if (!isOnlyRepresentative) {
          replacementIndex = index;
          break;
        }
      }
      if (replacementIndex >= 0) {
        selectedRecords[replacementIndex] = scopedCandidate;
        selectedRecords.sort((left, right) =>
          right.score - left.score || left.lexicalRank - right.lexicalRank || left.path.localeCompare(right.path));
      }
    }
  }
  const unmatchedIdentifier = (query.match(/\b[A-Za-z][A-Za-z0-9_]{5,}\b/g) ?? [])
    .filter((value) => /[0-9]|[a-z][A-Z]/.test(value))
    .some((value) => !candidates.some((candidate) =>
      `${candidate.path} ${candidate.title}`.toLowerCase().includes(value.toLowerCase())));
  const fileNameCounts = new Map();
  for (const item of records) {
    const key = basename(String(item.path ?? '')).toLowerCase();
    fileNameCounts.set(key, (fileNameCounts.get(key) ?? 0) + 1);
  }
  // As in SqliteContextSearchReader, count names before the limit. Two files
  // requested together need not compete for the same identity.
  const completeSourceList = sourceFiles.length > 0 && sourceFiles.every(file => fileNameCounts.get(file) === 1);
  const exactCount = records.filter(candidate => exactFileIdentity(candidate.path, query)).length;
  const confidenceCalibration = contextSearchRanking.confidenceCalibration ?? {};
  const ambiguityMaximumMargin = Number(confidenceCalibration.ambiguityMaximumMargin ?? 15);
  const highMinimumMargin = Number(confidenceCalibration.highMinimumMargin ?? 100);
  const mediumMinimumMargin = Number(confidenceCalibration.mediumMinimumMargin ?? 30);
  const confidenceImplementationChangeTypes = (confidenceCalibration.implementationChangeTypes ?? [])
    .map(value => String(value).toLowerCase());
  const documentationRecordTypes = (confidenceCalibration.documentationRecordTypes ?? [])
    .map(value => String(value).toLowerCase());
  let requestsMultipleLayers;
  const queryRequestsMultipleLayers = () => {
    if (requestsMultipleLayers === undefined) {
      requestsMultipleLayers = Boolean(confidenceCalibration.multiLayerQueryPattern) &&
        new RegExp(confidenceCalibration.multiLayerQueryPattern, 'iu').test(query);
    }
    return requestsMultipleLayers;
  };
  const decoratedRecords = selectedRecords.map((item, index) => {
    const originalIndex = item.rank - 1;
    const nextScore = records[originalIndex + 1]?.score;
    const scoreMargin = nextScore === undefined ? null : item.score - nextScore;
    const sameNameKey = basename(String(item.path ?? '')).toLowerCase();
    const sameNameCandidateCount = fileNameCounts.get(sameNameKey) ?? 1;
    const recordTypeMismatch = confidenceImplementationChangeTypes.includes(changeType)
      && documentationRecordTypes.includes(String(item.recordType ?? '').toLowerCase());
    const exact = exactFileIdentity(item.path, query);
    const multiLayerRequest = !exact && queryRequestsMultipleLayers();
    const requestedPair = completeSourceList && scoreMargin !== null &&
      isListedSource(item) && isListedSource(records[originalIndex + 1]);
    const closeAlternatives = !requestedPair && scoreMargin !== null && scoreMargin <= ambiguityMaximumMargin;
    const ambiguous = multiLayerRequest || unmatchedIdentifier || (exact && exactCount > 1) ||
      (!exact && (recordTypeMismatch || closeAlternatives));
    const confidence = ambiguous
      ? 'low'
      : exact ? 'high' : scoreMargin === null
        ? 'unknown'
        : scoreMargin >= highMinimumMargin
          ? 'high'
          : requestedPair || scoreMargin >= mediumMinimumMargin ? 'medium' : 'low';
    return {
      ...item,
      reasons: requestedPair && !ambiguous ? [...item.reasons, 'distinct requested source files'] : item.reasons,
      rank: index + 1,
      scoreMargin,
      confidence,
      ambiguous,
      ambiguityReason: multiLayerRequest ? 'multi-layer-request' : unmatchedIdentifier ? 'unmatched-query-identifier' : exact && exactCount > 1 ? 'multiple-exact-identities' : !exact && recordTypeMismatch ? 'record-type-change-type-mismatch' : ambiguous ? 'top-score-margin' : null,
      sameNameCandidateCount,
    };
  });
  // Resolve only the bounded result set. Legacy snapshots contain public keys directly.
  let catalog;
  const visibleRecords = decoratedRecords.map(item => {
    if (item.recordType !== 'query-document' || !item.recordKey.startsWith('@catalog:')) return item;
    catalog ??= database.prepare('SELECT record_key FROM query_documents WHERE search_key = ?');
    const row = catalog.get(item.recordKey);
    if (!row) throw new Error('Missing search catalogue key. Rebuild the code graph.');
    return { ...item, recordKey: row.record_key, title: expandSearchText(row.record_key) };
  });
  return {
    query,
    queryTerms: terms,
    ready: true,
    indexedDocuments,
    fingerprint,
    updatedAtUtc: database.prepare("SELECT value FROM metadata WHERE key='context_search_updated_at_utc'").get()?.value ?? null,
    records: visibleRecords,
    rankingSummary: {
      confidence: visibleRecords[0]?.confidence ?? 'none',
      ambiguous: visibleRecords[0]?.ambiguous ?? false,
      ambiguityReason: visibleRecords[0]?.ambiguityReason ?? null,
      topScoreMargin: visibleRecords[0]?.scoreMargin ?? null,
      sameNameCandidateCount: visibleRecords[0]?.sameNameCandidateCount ?? 0,
    },
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}

function relations(database, paths, kinds, limit) {
  const requested = paths.map((path) => path.replaceAll('\\', '/').replace(/\/$/, ''));
  const pathClauses = requested.length > 0 ? requested.map(() => '(f.path = ? OR f.path LIKE ?)').join(' OR ') : '1=1';
  const pathArguments = requested.flatMap((path) => [path, `${path}/%`]);
  const kindList = kinds.filter(Boolean);
  const kindClause = kindList.length > 0 ? `AND e.kind IN (${kindList.map(() => '?').join(',')})` : '';
  const rows = database.prepare(`
    SELECT f.path, e.kind, e.target, e.target_id targetId, e.line, e.evidence, e.confidence
    FROM typed_edges e JOIN files f ON f.id = e.file_id
    WHERE (${pathClauses}) ${kindClause}
    ORDER BY f.path, e.line, e.kind LIMIT ?
  `).all(...pathArguments, ...kindList, limit);
  return { requestedPaths: requested, kinds: kindList, relations: rows };
}

function coverage(database) {
  const symbolExists = database.prepare('SELECT 1 found FROM symbols s JOIN files f ON f.id=s.file_id WHERE s.name=? COLLATE NOCASE AND f.path=? LIMIT 1');
  const compareIndex = (relativePath) => {
    try {
      const index = JSON.parse(readFileSync(resolve(repositoryRoot, relativePath), 'utf8'));
      const symbols = Array.isArray(index.symbols) ? index.symbols.filter((item) => item?.name && item?.path) : [];
      const missing = symbols.filter((item) => !symbolExists.get(item.name, item.path));
      return { index: relativePath, total: symbols.length, covered: symbols.length - missing.length, missing: missing.length, missingSamples: missing.slice(0, 10).map((item) => ({ name: item.name, path: item.path })) };
    } catch (error) {
      return { index: relativePath, error: error.message, total: 0, covered: 0, missing: 0, missingSamples: [] };
    }
  };
  const byKind = database.prepare('SELECT kind, COUNT(*) count, COUNT(DISTINCT file_id) files FROM typed_edges GROUP BY kind ORDER BY kind').all();
  const languages = database.prepare('SELECT language, COUNT(*) files FROM files GROUP BY language ORDER BY language').all();
  return {
    parserVersion,
    files: database.prepare('SELECT COUNT(*) count FROM files').get().count,
    symbols: database.prepare('SELECT COUNT(*) count FROM symbols').get().count,
    typedEdges: database.prepare('SELECT COUNT(*) count FROM typed_edges').get().count,
    languages,
    relationKinds: byKind,
    legacySymbolCoverage: [
      compareIndex('.llm-wiki/generated/csharp-symbol-index.json'),
      compareIndex('.llm-wiki/generated/frontend-index.json'),
    ],
  };
}

function fingerprint(database, paths) {
  const requested = paths.map((path) => path.replaceAll('\\', '/').replace(/\/$/, ''));
  let rows;
  if (requested.length === 0) {
    rows = database.prepare('SELECT path, content_hash FROM files ORDER BY path').all();
  } else {
    const clauses = requested.map(() => '(path = ? OR path LIKE ?)').join(' OR ');
    rows = database.prepare(`SELECT path, content_hash FROM files WHERE ${clauses} ORDER BY path`).all(...requested.flatMap((path) => [path, `${path}/%`]));
  }
  return { requestedPaths: requested, fileCount: rows.length, fingerprint: sha256(`${parserVersion}\n${rows.map((row) => `${row.path}\0${row.content_hash}`).join('\n')}`) };
}

const [action = 'status', ...argumentsList] = process.argv.slice(2);
const options = Object.fromEntries(argumentsList.map((argument) => {
  const separator = argument.indexOf('=');
  return separator < 0 ? [argument.replace(/^--/, ''), 'true'] : [argument.slice(2, separator), argument.slice(separator + 1)];
}));
const databasePath = resolve(repositoryRoot, options.database ?? '.artifacts/llm-wiki/code-graph/code-graph.sqlite');
const graphCancellation = new AbortController();
const cancelGraph = () => graphCancellation.abort(new Error('Code graph operation cancelled.'));
process.once('SIGINT', cancelGraph);
process.once('SIGTERM', cancelGraph);
let database;
let graphProfileSucceeded = false;
try {
  if (options['path-stdin'] === 'true') {
    if (options.path !== undefined) throw new Error('Use either --path or --path-stdin, not both.');
    const paths = JSON.parse(readFileSync(0, 'utf8'));
    if (!Array.isArray(paths) || paths.some((path) => typeof path !== 'string')) {
      throw new Error('Path stdin must contain a JSON array of strings.');
    }
    options.path = paths.join(';');
  }
  let result;
  const prepareTestPlan = action === 'compiled-context' && options['compiled-mode'] === 'test-plan' &&
    options['prepare-test-plan'] === 'true';
  if (action === 'build') {
    result = await withBuildLock(async () => {
      const openStarted = performance.now();
      let opened = openDatabaseForBuild(databasePath);
      recordGraphPhase('databaseOpen', openStarted);
      database = opened.database;
      try {
        const completeBuild = async () => {
          const buildResult = await buildStableSnapshot(
            settled => build(database, options.force === 'true', options['skip-typescript'] === 'true',
              options['reuse-current'] === 'true' && !opened.recoveredFromCorruption, settled),
            () => {
              const started = performance.now();
              return changeSetSnapshot().finally(() => recordGraphPhase('sourceSnapshot', started));
            }, graphCancellation.signal);
          if (buildResult.reusedCurrent) return buildResult;
          const publishStarted = performance.now();
          writeFileSync(graphDependencyFingerprintPath(databasePath), `${buildResult.graphDependencyFingerprint}\n`, 'utf8');
          recordGraphPhase('fingerprintPublication', publishStarted);
          if (writerProfile) writerProfile.walFileBytesAfter = statSync(databasePath + '-wal', { throwIfNoEntry: false })?.size ?? 0;
          return {
            ...buildResult,
            recoveredFromCorruption: opened.recoveredFromCorruption,
            quarantinedPaths: opened.quarantinedPaths,
          };
        };
        try {
          return await completeBuild();
        } catch (error) {
          if (opened.recoveredFromCorruption || !isDatabaseCorruption(error)) throw error;
          try { database.close(); } finally { database = undefined; }
          const quarantinedPaths = quarantineCorruptDatabase(databasePath);
          opened = {
            database: openDatabase(databasePath),
            recoveredFromCorruption: true,
            quarantinedPaths,
          };
          database = opened.database;
          return await completeBuild();
        }
      } finally {
        // Last close can synchronously checkpoint the WAL when there is no MCP reader.
        const closeStarted = performance.now();
        database?.close();
        recordGraphPhase('databaseClose', closeStarted);
        database = undefined;
      }
    }, duration => { graphPhaseMs.lockWait = duration; }, graphCancellation.signal,
    options['reuse-current'] === 'true' && options.force !== 'true' && options['write-cache-kib'] === undefined
      ? readCommittedPublication : undefined);
  } else {
    database = openDatabase(prepareTestPlan && !existsSync(databasePath) ? ':memory:' : databasePath);
    // Batch search already owns its transaction. Other read commands also need
    // one snapshot across metadata validation, payloads and diagnostics.
    if (action !== 'search-batch') database.exec('BEGIN');
  }
  if (action === 'build') { /* result was produced while holding the build lock */ }
  else if (action === 'ownership-audit') result = inspectProjectionOwnership(database, discoverProjectOwnership(repositoryPaths()));
  else if (action === 'build-plan') result = buildPlan(database, options.force === 'true');
  else if (action === 'symbol') result = { query: options.query ?? '', symbols: findSymbols(database, options.query ?? '', Number(options.limit ?? 20)) };
  else if (action === 'consumers') result = consumers(database, options.query ?? '', Number(options.limit ?? 50));
  else if (action === 'impact') result = impact(database, (options.path ?? '').split(';').filter(Boolean),
    Number(options.limit ?? 100), options['record-kind'] === 'test-plan');
  else if (action === 'trace') result = rankedTrace(database, options.query ?? '', Number(options.limit ?? 50), {
    module: options.module, pathPrefix: options['path-prefix'], symbolKind: options['symbol-kind'], layer: options.layer,
  });
  else if (action === 'search') result = searchContext(database, options.query ?? '', Number(options.limit ?? 20), {
    module: options.module, path: options.path, changeType: options['change-type'],
  });
  else if (action === 'search-batch') {
    const inputPath = resolve(repositoryRoot, options.input ?? '');
    const requests = JSON.parse(readFileSync(inputPath, 'utf8'));
    result = searchContextBatch(database, requests, searchContext);
  }
  else if (action === 'relations') result = relations(database, (options.path ?? '').split(';').filter(Boolean), (options.kind ?? '').split(';').filter(Boolean), Number(options.limit ?? 100));
  else if (action === 'coverage') result = coverage(database);
  else if (action === 'fingerprint') result = fingerprint(database, (options.path ?? '').split(';').filter(Boolean));
  else if (action === 'query') result = queryDocuments(
    database,
    options.category ?? 'modules',
    options.query ?? '',
    Number(options.limit ?? 50),
    options['record-kind'] ?? '',
    options['path-prefix'] ?? '',
    options['exclude-path-prefix'] ?? '',
    options['only-unreferenced'] === 'true',
  );
  else if (action === 'backend-contract') result = backendContractContext(database, options.view ?? 'all', options.query ?? '', Number(options.limit ?? 30));
  else if (action === 'frontend-contract') result = frontendContractContext(database, options.view ?? 'all', options.query ?? '', Number(options.limit ?? 30));
  else if (action === 'task-brief-impact') result = taskBriefImpactContext(database, (options.path ?? '').split(';').filter(Boolean));
  else if (action === 'sensitive-data') result = sensitiveDataContext(database, options.view ?? 'all', (options.query ?? '').split(';').filter(Boolean), (options.path ?? '').split(';').filter(Boolean), options.filter === 'true', Number(options.limit ?? 30));
  else if (action === 'frontend-runtime-owner') result = frontendRuntimeOwnerContext(database, options.query ?? '', (options.path ?? '').split(';').filter(Boolean), Number(options.limit ?? 5));
  else if (action === 'frontend-trace') result = frontendTraceContext(database, options.query ?? '', Number(options.limit ?? 10));
  else if (action === 'compiled-context') {
    result = compiledContext(database, options);
    if (!result.ready && prepareTestPlan) result = privateTestPlanContext(options);
  }
  else if (action === 'read-index') result = queryStandaloneIndex(database, repositoryRoot, {
    index: options.index, query: options.query ?? '', limit: Number(options.limit ?? 12),
  });
  else if (action === 'security-evidence') result = querySecurityEvidence(database, repositoryRoot, Number(options.limit ?? 12));
  else {
    const currentChangeSet = await changeSetSnapshot();
    const indexedChangeSetFingerprint = database.prepare("SELECT value FROM metadata WHERE key='change_set_fingerprint'").get()?.value ?? null;
    result = {
    action: 'status',
    databasePath,
    parserVersion: database.prepare("SELECT value FROM metadata WHERE key='parser_version'").get()?.value ?? null,
    files: database.prepare('SELECT COUNT(*) count FROM files').get().count,
    symbols: database.prepare('SELECT COUNT(*) count FROM symbols').get().count,
    tokens: database.prepare('SELECT COUNT(*) count FROM file_tokens').get().count,
    typedEdges: database.prepare('SELECT COUNT(*) count FROM typed_edges').get().count,
    searchDocuments: contextDocumentCount(database),
    queryCategories: database.prepare('SELECT category, COUNT(*) count FROM query_documents GROUP BY category ORDER BY category').all(),
    querySources: database.prepare("SELECT substr(key,14) category, value contentHash FROM metadata WHERE key LIKE 'query_source:%' ORDER BY key").all(),
    typescriptProjectionComplete: database.prepare("SELECT value FROM metadata WHERE key='typescript_projection_complete'").get()?.value === 'true',
    searchFingerprint: database.prepare("SELECT value FROM metadata WHERE key='context_search_fingerprint'").get()?.value ?? null,
    changeSetFingerprint: indexedChangeSetFingerprint,
    changeSetGitHead: database.prepare("SELECT value FROM metadata WHERE key='change_set_git_head'").get()?.value ?? null,
    currentChangeSetFingerprint: currentChangeSet.fingerprint,
    currentChangeSetGitHead: currentChangeSet.head,
    currentWorkspace: {
      repositoryRoot,
      head: currentChangeSet.head,
      fingerprint: currentChangeSet.fingerprint,
      changedPathCount: currentChangeSet.changedPaths.length,
      fresh: indexedChangeSetFingerprint === currentChangeSet.fingerprint,
    },
    changeSetFresh: indexedChangeSetFingerprint === currentChangeSet.fingerprint,
    contextSearchUpdatedAtUtc: database.prepare("SELECT value FROM metadata WHERE key='context_search_updated_at_utc'").get()?.value ?? null,
    compiledIndexes: database.prepare('SELECT index_name indexName, source_path sourcePath, content_hash contentHash FROM compiled_indexes ORDER BY index_name').all(),
    };
  }
  if (action !== 'build' && action !== 'search-batch') database.exec('COMMIT');
  if (action === 'build' && options.timings === 'true') result.phasesMs = graphPhaseMs;
  process.stdout.write(`${JSON.stringify(result)}\n`);
  graphProfileSucceeded = true;
} finally {
  process.removeListener('SIGINT', cancelGraph);
  process.removeListener('SIGTERM', cancelGraph);
  database?.close();
  if (graphProfileDirectory) {
    mkdirSync(graphProfileDirectory, { recursive: true });
    writeFileSync(resolve(graphProfileDirectory, `${process.pid}-${randomUUID()}.json`), JSON.stringify({
      schemaVersion: 1, action, databasePath, succeeded: graphProfileSucceeded,
      totalMs: performance.now() - graphProfileStarted, phasesMs: graphPhaseMs, roslynMode, writer: writerProfile,
    }));
  }
}
