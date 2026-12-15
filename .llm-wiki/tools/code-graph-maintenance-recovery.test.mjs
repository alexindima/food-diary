import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspectProjectionCompleteness } from './code-graph-maintenance.mjs';

test('ordinary graph build repairs missing feature and identity mirrors despite an unchanged source fingerprint', async () => {
  const root = resolve(import.meta.dirname, '../..');
  const directory = mkdtempSync(join(root, '.artifacts/llm-wiki/recovery-regression-'));
  const path = join(directory, 'graph.sqlite');
  const source = new DatabaseSync(join(root, '.artifacts/llm-wiki/code-graph/code-graph.sqlite'), { readOnly: true });
  try { await backup(source, path); } finally { source.close(); }
  try {
    // First bring the private fixture to precisely the current source fingerprint.
    const build = (...options) => JSON.parse(execFileSync(process.execPath,
      [join(import.meta.dirname, 'code-graph.mjs'), 'build', `--database=${path}`, ...options], { cwd: root, encoding: 'utf8', timeout: 120000 }));
    const originalBuild = build();
    const waiter = build('--reuse-current');
    assert.equal(waiter.reusedCurrent, true, 'a waiting MCP client must reuse the completed projection');
    assert.equal(waiter.changeSetFingerprint, originalBuild.changeSetFingerprint);
    writeFileSync(path + '.fingerprint', '0'.repeat(64));
    const interrupted = build('--reuse-current');
    assert.notEqual(interrupted.reusedCurrent, true, 'an incomplete publication must finish dependency validation');
    assert.equal(interrupted.graphDependencyFingerprint, originalBuild.graphDependencyFingerprint);
    const changed = new DatabaseSync(path);
    changed.prepare("UPDATE metadata SET value = 'older' WHERE key = 'change_set_fingerprint'").run();
    changed.close();
    const refreshed = build('--reuse-current');
    assert.equal(refreshed.changeSetFingerprint, originalBuild.changeSetFingerprint);
    assert.notEqual(refreshed.reusedCurrent, true);
    assert.throws(() => execFileSync(process.execPath,
      [join(import.meta.dirname, 'code-graph.mjs'), 'build', `--database=${path}`, '--write-cache-kib=0'],
      { cwd: root, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] }), /Graph write cache must be an integer/);
    let db = new DatabaseSync(path);
    const count = db.prepare('SELECT COUNT(*) count FROM context_search_features').get().count;
    const original = db.prepare('SELECT * FROM context_search_features ORDER BY context_rowid LIMIT 1').get();
    const originalIdentity = db.prepare('SELECT * FROM context_search_identity WHERE rowid = ?').get(original.context_rowid);
    db.prepare('DELETE FROM context_search_identity WHERE rowid = ?').run(original.context_rowid);
    db.close();
    const identityRepair = build('--reuse-current');
    assert.equal(identityRepair.contextSearch.mode, 'mirror-repair');
    assert.equal(identityRepair.contextSearch.repairedIdentity, 1);
    db = new DatabaseSync(path);
    assert.deepEqual(db.prepare('SELECT * FROM context_search_identity WHERE rowid = ?').get(original.context_rowid), originalIdentity);
    db.prepare('DELETE FROM context_search_features WHERE context_rowid = ?').run(original.context_rowid);
    assert.equal(inspectProjectionCompleteness(db)[0].kind, 'missing-projection-features');
    db.close();
    const featuresRepair = build();
    assert.equal(featuresRepair.contextSearch.mode, 'mirror-repair');
    assert.equal(featuresRepair.contextSearch.repairedFeatures, 1);
    db = new DatabaseSync(path);
    try {
      assert.equal(inspectProjectionCompleteness(db).length, 0);
      assert.equal(db.prepare('SELECT COUNT(*) count FROM context_search_features').get().count, count);
      assert.deepEqual(db.prepare('SELECT * FROM context_search_features WHERE context_rowid = ?').get(original.context_rowid), original);
      assert.deepEqual(db.prepare('SELECT * FROM context_search_identity WHERE rowid = ?').get(original.context_rowid), originalIdentity);
    } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
