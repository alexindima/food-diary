// One-shot maintenance for the local graph only. A passive checkpoint never
// waits for readers or a competing writer. A later build can finish the work.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const graph = resolve(import.meta.dirname, '../../.artifacts/llm-wiki/code-graph/code-graph.sqlite');
if (existsSync(graph + '-wal')) {
  // Never create a new database while the graph is being rebuilt or removed.
  const db = new DatabaseSync(pathToFileURL(graph).href + '?mode=rw');
  try {
    db.exec('PRAGMA busy_timeout = 0; PRAGMA wal_checkpoint(PASSIVE)');
  } finally {
    db.close();
  }
}
