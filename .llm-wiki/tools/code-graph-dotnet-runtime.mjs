import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { basename, dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { runGraphProcess } from './code-graph-process.mjs';

const hash = (path) => existsSync(path)
  ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;

export function runtimeCache({ repositoryRoot, projectPath, assemblyPath, sourcePaths = [] }) {
  const inputs = [projectPath, ...sourcePaths, ...['Directory.Build.props', 'Directory.Packages.props', 'global.json', 'NuGet.Config']
    .map((path) => resolve(repositoryRoot, path))];
  const inputHash = () => createHash('sha256').update(JSON.stringify(inputs.map((path) => [path, hash(path)]))).digest('hex');
  const fingerprint = inputHash();
  const markerPath = `${assemblyPath}.build-inputs.json`;
  const stem = assemblyPath.replace(/\.dll$/, '');
  function readOutputs(directory) {
    const dependencies = JSON.parse(readFileSync(resolve(directory, basename(`${stem}.deps.json`)), 'utf8'));
    const target = dependencies.targets[dependencies.runtimeTarget.name];
    if (!target) throw new Error('The runtime dependency target is missing.');
    const files = new Set([assemblyPath, `${stem}.deps.json`, `${stem}.runtimeconfig.json`]);
    for (const library of Object.values(target)) {
      for (const asset of Object.keys(library.runtime ?? {})) {
        if (asset.endsWith('.dll')) files.add(resolve(dirname(assemblyPath), basename(asset)));
      }
    }
    return [...files].sort().map((path) => {
      const value = hash(resolve(directory, basename(path)));
      if (!value) throw new Error(`Missing runtime dependency: ${path}`);
      return [path, value];
    });
  }
  return {
    current() {
      try {
        const marker = JSON.parse(readFileSync(markerPath, 'utf8'));
        return marker.fingerprint === fingerprint && JSON.stringify(marker.outputs) === JSON.stringify(readOutputs(dirname(assemblyPath)));
      } catch {
        return false;
      }
    },
    record(directory = dirname(assemblyPath)) {
      const outputs = readOutputs(directory);
      if (inputHash() !== fingerprint) throw new Error('Runtime inputs changed during compilation. Retry preparation.');
      writeFileSync(resolve(directory, basename(markerPath)), `${JSON.stringify({ schemaVersion: 1, fingerprint, outputs })}\n`, 'utf8');
    },
  };
}

export async function ensureDotnetToolRuntime(options) {
  const { repositoryRoot, projectPath, signal } = options;
  const cache = runtimeCache(options);
  if (cache.current()) return false;
  await runGraphProcess('dotnet', ['build', projectPath, '-c', 'Release', '--no-incremental', '--nologo', '--verbosity', 'quiet'], { cwd: repositoryRoot, signal });
  cache.record();
  return true;
}

// Publish only on explicit preparation. A graph lookup must never pay for
// crossgen2 or require a runtime-specific SDK pack in a private snapshot.
export async function resolveRoslynRuntime(repositoryRoot, { prepare = false, signal } = {}) {
  const project = resolve(repositoryRoot, '.llm-wiki/tools/roslyn-extractor');
  const projectPath = resolve(project, 'LlmWiki.RoslynExtractor.csproj');
  const sourcePaths = [resolve(project, 'Program.cs')];
  const dll = 'LlmWiki.RoslynExtractor.dll';
  const root = resolve(repositoryRoot, '.artifacts/llm-wiki/roslyn-ready', `${process.platform}-${process.arch}`);
  const ready = resolve(root, 'runtime', dll);
  if (prepare || existsSync(ready)) {
    const props = resolve(project, 'ReadyToRun.props');
    const cache = runtimeCache({ repositoryRoot, projectPath, assemblyPath: ready, sourcePaths: [...sourcePaths, props] });
    if (cache.current()) return ready;
    if (prepare) {
      mkdirSync(root, { recursive: true });
      // Fresh intermediates also cover source edits that preserve timestamps.
      const work = mkdtempSync(resolve(root, 'publish-'));
      const staged = resolve(work, 'runtime');
      try {
        await runGraphProcess('dotnet', ['publish', projectPath, '-c', 'Release', '--use-current-runtime',
          '--no-self-contained', '--artifacts-path', work, '--output', staged, '--nologo', '--verbosity', 'quiet',
          '-p:PublishReadyToRun=true', '-p:UseAppHost=false', `-p:DirectoryBuildPropsPath=${props}`],
          { cwd: repositoryRoot, signal });
        cache.record(staged);
        // Replace only complete directories. Another session may have won the race.
        if (cache.current()) return ready;
        try {
          if (existsSync(dirname(ready)) && !await retireRuntime(ready, work, cache, signal)) return ready;
          renameSync(staged, dirname(ready));
        } catch (error) {
          if (!cache.current()) throw error;
        }
        return ready;
      } finally {
        rmSync(work, { recursive: true, force: true, maxRetries: 3 });
      }
    }
  }
  const assemblyPath = resolve(project, 'bin/Release/net11.0', dll);
  await ensureDotnetToolRuntime({ repositoryRoot, projectPath, assemblyPath, sourcePaths, signal });
  return assemblyPath;
}

const maxResponse = 128 * 1024 * 1024;

export function roslynIdleMs({ prepared, primary, semantic, platform = process.platform, env = process.env }) {
  if (!prepared || !primary || !semantic || platform !== 'win32' || env.CI ||
      env.LLM_WIKI_READ_ONLY_SOURCE_ROOT || env.LLM_WIKI_SMOKE_MAX_CONCURRENCY) return 0;
  const ms = Number(env.LLM_WIKI_ROSLYN_IDLE_MS ?? 300000);
  return Number.isInteger(ms) && ms >= 1000 && ms <= 300000 ? ms : 0;
}

// Bind the random instance to the checkout and the validated build (including
// its dependencies). Copying a marker cannot connect two different worktrees.
export function roslynPipeName(dll, instance) {
  const identity = createHash('sha256').update(dll).update(instance)
    .update(readFileSync(dll + '.build-inputs.json')).digest('hex');
  return 'fd-roslyn-' + identity.slice(0, 32);
}

function workerName(dll) {
  try { return roslynPipeName(dll, readFileSync(dll + '.pipe', 'utf8')); }
  catch { return null; }
}

async function exchange(name, payload, signal, inputSent) {
  const socket = createConnection({ path: '\\\\.\\pipe\\' + name, signal });
  try {
    const header = Buffer.alloc(4);
    header.writeUInt32LE(payload.length);
    socket.write(Buffer.concat([header, payload]), error => { if (!error) inputSent?.(); });
    let received = 0, response;
    for await (let chunk of socket) {
      if (received < 4) {
        const read = chunk.copy(header, received, 0, 4 - received);
        received += read;
        if (received < 4) continue;
        const size = header.readUInt32LE();
        if (!size || size > maxResponse) throw new Error('Invalid Roslyn response length.');
        response = Buffer.allocUnsafe(size);
        chunk = chunk.subarray(read);
      }
      if (chunk.length > response.length - (received - 4)) throw new Error('Excess Roslyn data.');
      received += chunk.copy(response, received - 4);
      if (received === response.length + 4) return response.toString('utf8');
    }
    if (payload.length) throw new Error('Incomplete Roslyn response.');
  } finally { socket.destroy(); }
}

// Windows can keep the DLLs locked briefly after the pipe closes. Never
// terminate an active writer or retire a concurrent publisher's fresh runtime.
async function retireRuntime(dll, work, cache, signal) {
  const until = performance.now() + 5000;
  for (;;) {
    signal?.throwIfAborted();
    if (cache.current()) return false;
    try {
      const name = workerName(dll);
      if (name) {
        try { await exchange(name, Buffer.alloc(0), AbortSignal.timeout(1500)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (cache.current()) return false;
      }
      renameSync(dirname(dll), resolve(work, 'stale'));
      return true;
    } catch (error) {
      if (performance.now() >= until || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      await delay(100, undefined, { signal });
    }
  }
}

async function requestWorker(dll, cwd, payload, idleMs, signal, inputSent) {
  const timeout = AbortSignal.timeout(60000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const previous = workerName(dll);
  if (previous) {
    try { return { output: await exchange(previous, payload, deadline, inputSent), mode: 'warm' }; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  deadline.throwIfAborted();
  // The default graph's writer lock serializes startup and publication.
  const instance = randomUUID();
  const name = roslynPipeName(dll, instance);
  // The short-lived launcher isolates the worker from inherited MCP handles.
  await runGraphProcess('dotnet', [dll, '--start-worker', name, String(idleMs)],
    { cwd, signal: deadline, timeout: 5000 });
  const started = performance.now();
  for (;;) {
    try {
      const output = await exchange(name, payload, deadline, inputSent);
      writeFileSync(dll + '.pipe', instance, 'utf8');
      return { output, mode: 'started' };
    } catch (error) {
      if (error.code !== 'ENOENT' || performance.now() - started > 3000) throw error;
      await delay(20, undefined, { signal: deadline });
    }
  }
}

export async function extractWithRoslyn(dll, cwd, request, { primary, signal, inputSent }) {
  signal?.throwIfAborted();
  const prepared = dll === resolve(cwd, '.artifacts/llm-wiki/roslyn-ready',
    process.platform + '-' + process.arch, 'runtime/LlmWiki.RoslynExtractor.dll');
  const idleMs = roslynIdleMs({ prepared, primary, semantic: request.semantic });
  const input = JSON.stringify(request);
  const reuse = idleMs && Buffer.byteLength(input) <= 1024 * 1024;
  if (reuse) {
    try {
      const { output, mode } = await requestWorker(dll, cwd, Buffer.from(input), idleMs, signal, inputSent);
      const records = JSON.parse(output);
      // Roslyn groups targets by project. Interleaved projects can therefore
      // return a different order, but each requested path must occur once.
      const missing = new Set(request.paths);
      if (Array.isArray(records) && records.length === request.paths.length &&
          records.every(row => missing.delete(row.path) && Array.isArray(row.symbols) &&
            Array.isArray(row.tokens) && Array.isArray(row.edges)) && !missing.size) {
        return { records, mode };
      }
    } catch {
      // On cancellation the writer must roll back, never launch another process.
      signal?.throwIfAborted();
    }
  }
  const output = await runGraphProcess('dotnet', [dll, '--stdin'], { cwd, input, inputSent, maxBuffer: maxResponse, signal });
  return { records: JSON.parse(output), mode: reuse ? 'fallback' : 'once' };
}

if (import.meta.main && process.argv[2] === '--prepare-roslyn') {
  console.log(await resolveRoslynRuntime(resolve(import.meta.dirname, '../..'), { prepare: true }));
}
