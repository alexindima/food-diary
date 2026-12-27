import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { ensureDotnetToolRuntime, extractWithRoslyn, resolveRoslynRuntime, roslynIdleMs,
  roslynPipeName, runtimeCache } from './code-graph-dotnet-runtime.mjs';

test('warm workers are limited to prepared local Windows semantic updates on the primary database', () => {
  const local = { prepared: true, semantic: true, primary: true, platform: 'win32', env: {} };
  assert.equal(roslynIdleMs(local), 300000);
  for (const change of [{ prepared: false }, { semantic: false }, { primary: false }, { platform: 'linux' }]) {
    assert.equal(roslynIdleMs({ ...local, ...change }), 0);
  }
  for (const env of [{ CI: 'true' }, { LLM_WIKI_READ_ONLY_SOURCE_ROOT: '/snapshot' },
    { LLM_WIKI_SMOKE_MAX_CONCURRENCY: '1' }, ...['0', '-1', '999', '300001', 'NaN'].map(LLM_WIKI_ROSLYN_IDLE_MS => ({ LLM_WIKI_ROSLYN_IDLE_MS }))]) {
    assert.equal(roslynIdleMs({ ...local, env }), 0);
  }
  assert.equal(roslynIdleMs({ ...local, env: { LLM_WIKI_ROSLYN_IDLE_MS: '1500' } }), 1500);
});

test('a copied pipe marker cannot reuse another checkout or another runtime', t => {
  const root = mkdtempSync(resolve(tmpdir(), 'wiki-runtime-key-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const a = resolve(root, 'one.dll'), b = resolve(root, 'two.dll');
  for (const dll of [a, b]) writeFileSync(dll + '.build-inputs.json', 'original');
  const key = roslynPipeName(a, 'worker');
  assert.notEqual(key, roslynPipeName(b, 'worker'));
  assert.notEqual(key, roslynPipeName(a, 'new worker'));
  writeFileSync(a + '.build-inputs.json', 'modified');
  assert.notEqual(key, roslynPipeName(a, 'worker'));
});

test('the Windows client accepts fragmented project-grouped responses and closes on cancellation',
  { skip: process.platform !== 'win32', timeout: 15000 }, async t => {
    const root = mkdtempSync(resolve(tmpdir(), 'wiki-pipe-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const dll = resolve(root, '.artifacts/llm-wiki/roslyn-ready', process.platform + '-' + process.arch,
      'runtime/LlmWiki.RoslynExtractor.dll');
    mkdirSync(dirname(dll), { recursive: true });
    const instance = randomUUID();
    writeFileSync(dll + '.build-inputs.json', 'test');
    writeFileSync(dll + '.pipe', instance);
    const request = { paths: ['A/One.cs', 'B/Два.cs', 'A/Three.cs'], semantic: true };
    const records = [0, 2, 1].map(i => ({ path: request.paths[i], tokens: [], symbols: [], edges: [] }));
    const body = Buffer.from(JSON.stringify(records));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(body.length);
    const controller = new AbortController();
    let calls = 0;
    const server = createServer(client => {
      client.once('data', () => {
        if (++calls === 2) return controller.abort(new Error('writer cancelled'));
        client.write(header.subarray(0, 2));
        setImmediate(() => client.write(Buffer.concat([header.subarray(2), body])));
      });
    });
    t.after(() => server.close());
    server.listen('\\\\.\\pipe\\' + roslynPipeName(dll, instance));
    await once(server, 'listening');
    for (const key of ['CI', 'LLM_WIKI_SMOKE_MAX_CONCURRENCY', 'LLM_WIKI_READ_ONLY_SOURCE_ROOT', 'LLM_WIKI_ROSLYN_IDLE_MS']) {
      const previous = process.env[key];
      delete process.env[key];
      if (previous !== undefined) t.after(() => { process.env[key] = previous; });
    }
    let submitted = 0;
    const run = () => extractWithRoslyn(dll, root, request, {
      primary: true, signal: controller.signal, inputSent: () => submitted++,
    });
    assert.deepEqual(await run(), { records, mode: 'warm' });
    assert.equal(submitted, 1);
    await assert.rejects(run(), /writer cancelled/);
    assert.equal(calls, 2);
  });

test('private runtime recovers missing Roslyn dependencies and same-time source changes', { timeout: 120000 }, async t => {
  const artifacts = resolve(import.meta.dirname, '../../.artifacts/llm-wiki/dotnet-bootstrap-regression');
  mkdirSync(artifacts, { recursive: true });
  const root = mkdtempSync(resolve(artifacts, 'runtime-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  writeFileSync(resolve(root, 'Directory.Build.props'), '<Project><PropertyGroup><ManagePackageVersionsCentrally>false</ManagePackageVersionsCentrally></PropertyGroup></Project>');
  writeFileSync(resolve(root, 'Directory.Packages.props'), '<Project><PropertyGroup><ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally></PropertyGroup><ItemGroup><PackageVersion Include="Microsoft.CodeAnalysis.CSharp" Version="5.9.0" /></ItemGroup></Project>');
  const project = resolve(root, '.llm-wiki/tools/roslyn-extractor');
  mkdirSync(project, { recursive: true });
  const projectPath = resolve(project, 'LlmWiki.RoslynExtractor.csproj');
  writeFileSync(projectPath, '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net11.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Microsoft.CodeAnalysis.CSharp" /></ItemGroup></Project>');
  const source = resolve(project, 'Program.cs');
  const first = 'System.Console.WriteLine("before:" + typeof(Microsoft.CodeAnalysis.CSharp.CSharpCompilation).Name);';
  writeFileSync(source, first);
  const assemblyPath = resolve(project, 'bin/Release/net11.0/LlmWiki.RoslynExtractor.dll');
  const options = { repositoryRoot: root, projectPath, assemblyPath, sourcePaths: [source] };
  const run = () => execFileSync('dotnet', [assemblyPath], { encoding: 'utf8' }).trim();
  assert.equal(await ensureDotnetToolRuntime(options), true);
  assert.equal(run(), 'before:CSharpCompilation');
  assert.equal(await ensureDotnetToolRuntime(options), false);
  assert.equal(await resolveRoslynRuntime(root), assemblyPath);
  const ready = resolve(root, '.artifacts/llm-wiki/roslyn-ready', `${process.platform}-${process.arch}`, 'runtime/LlmWiki.RoslynExtractor.dll');
  // Exercise selection and recovery without requiring a platform SDK pack in CI.
  const publishProps = resolve(project, 'ReadyToRun.props');
  writeFileSync(publishProps, '<Project />');
  cpSync(dirname(assemblyPath), dirname(ready), { recursive: true });
  const cache = runtimeCache({ ...options, assemblyPath: ready, sourcePaths: [source, publishProps] });
  cache.record();
  assert.equal(await resolveRoslynRuntime(root), ready);
  writeFileSync(publishProps, '<Project><!-- changed --></Project>');
  assert.throws(() => cache.record(), /inputs changed/);
  assert.equal(await resolveRoslynRuntime(root), assemblyPath);
  writeFileSync(publishProps, '<Project />');
  assert.equal(await resolveRoslynRuntime(root), ready);
  const stamp = statSync(ready);
  writeFileSync(ready, 'incomplete publish');
  utimesSync(ready, stamp.atime, stamp.mtime);
  assert.equal(await resolveRoslynRuntime(root), assemblyPath);
  assert.equal(readFileSync(ready, 'utf8'), 'incomplete publish');
  rmSync(resolve(dirname(assemblyPath), 'Microsoft.CodeAnalysis.dll'));
  assert.equal(await ensureDotnetToolRuntime(options), true);
  assert.equal(run(), 'before:CSharpCompilation');
  const timestamp = statSync(source);
  writeFileSync(source, first.replace('before:', 'after::'));
  utimesSync(source, timestamp.atime, timestamp.mtime);
  assert.equal(await ensureDotnetToolRuntime(options), true);
  assert.equal(run(), 'after::CSharpCompilation');
  const props = resolve(root, 'Directory.Build.props');
  const before = JSON.parse(readFileSync(`${assemblyPath}.build-inputs.json`, 'utf8')).fingerprint;
  const propsTime = statSync(props);
  writeFileSync(props, readFileSync(props, 'utf8').replace('</Project>', '<!-- changed build input --></Project>'));
  utimesSync(props, propsTime.atime, propsTime.mtime);
  assert.equal(await ensureDotnetToolRuntime(options), true);
  assert.notEqual(JSON.parse(readFileSync(`${assemblyPath}.build-inputs.json`, 'utf8')).fingerprint, before);
});
