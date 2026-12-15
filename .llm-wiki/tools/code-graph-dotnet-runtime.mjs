import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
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
          if (existsSync(dirname(ready))) renameSync(dirname(ready), resolve(work, 'stale'));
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

if (import.meta.main && process.argv[2] === '--prepare-roslyn') {
  console.log(await resolveRoslynRuntime(resolve(import.meta.dirname, '../..'), { prepare: true }));
}
