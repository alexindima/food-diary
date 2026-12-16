import { posix } from 'node:path';
import { createHash } from 'node:crypto';
import { markdownDestinations } from './wiki-markdown-links.mjs';

// Only exact Git-confirmed moves can rewrite provenance. Narrative claims and
// ambiguous/missing targets remain review work, never speculative replacements.
export function repairWikiReferences(text, page, moves, existingPaths) {
  const findings = [];
  let frontMatter = false;
  let inSources = false;
  let repaired = 0;
  const relocate = (target, kind) => {
    if (existingPaths.has(target)) return target;
    const replacement = moves.get(target);
    const safe = replacement && existingPaths.has(replacement);
    findings.push({ kind, path: page, missing: target, replacement: safe ? replacement : null, repairable: !!safe });
    if (!safe) return target;
    repaired++;
    return replacement;
  };
  let result = text.split(/(?<=\n)/).map((line, index) => {
    if (line.trim() === '---') { frontMatter = index === 0; inSources = false; return line; }
    if (!frontMatter) return line;
    if (/^sources:\s*$/.test(line.trimEnd())) { inSources = true; return line; }
    if (/^\S/.test(line)) inSources = false;
    const match = inSources && /^(\s+-\s+)([^\r\n]+)(\r?\n)?$/.exec(line);
    if (!match) return line;
    return `${match[1]}${relocate(match[2], 'missing-source')}${match[3] ?? ''}`;
  }).join('');
  for (const node of markdownDestinations(result).reverse()) {
    const href = node.href.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/g, '$1');
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) continue;
    const split = href.search(/[?#]/);
    const link = split < 0 ? href : href.slice(0, split);
    const suffix = split < 0 ? '' : href.slice(split);
    let decoded;
    try { decoded = decodeURIComponent(link); } catch { continue; }
    const target = posix.normalize(posix.join(posix.dirname(page), decoded));
    if (target.startsWith('../')) continue;
    const replacement = relocate(target, 'missing-link');
    if (replacement === target) continue;
    const relative = posix.relative(posix.dirname(page), replacement);
    const encoded = relative.split('/').map(segment => encodeURIComponent(segment).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
    result = result.slice(0, node.start) + encoded + suffix + result.slice(node.end);
  }
  return { text: result, findings, repaired };
}

// Derive module ownership from project identity, independently of physical
// folder names. Unknown project roles remain visible rather than guessed.
export function discoverProjectOwnership(paths) {
  return paths.filter(path => path.endsWith('.csproj')).flatMap(path => {
    const normalized = path.replaceAll('\\', '/');
    const name = normalized.split('/').at(-1).slice(0, -7);
    const match = /^FoodDiary\.Modules\.([^.]+)\.(.+)$/.exec(name);
    const layers = { Application: 'application', 'Application.Abstractions': 'abstractions',
      Domain: 'domain', 'Domain.Contracts': 'domain', Infrastructure: 'infrastructure',
      PersistenceModel: 'persistence', Presentation: 'api', 'Presentation.Contracts': 'api',
      'Presentation.Mappings': 'api', Contracts: 'contracts', 'Service.Contracts': 'contracts',
      // Products/FoodQuality/AGENTS.md owns the pure score/grade formula.
      FoodQuality: 'domain' };
    let owner, role, layer;
    if (match) {
      [, owner, role] = match;
      layer = /Tests?$/.test(role) ? 'tests' : layers[role];
    } else {
      // Project identity remains stable when hosts/services/shared libraries move.
      // Unknown identities stay in the inventory and become explicit findings.
      owner = name;
      role = name.replace(/^FoodDiary\./, '');
      const suffixRoles = { ...layers, 'Domain.Primitives': 'domain', 'Presentation.Api': 'api',
        'Application.Runtime': 'application', 'Persistence.Runtime': 'persistence',
        'Persistence.PostgreSql': 'persistence',
        'Persistence.Abstractions': 'abstractions', Abstractions: 'abstractions',
        'Integrations.Http': 'infrastructure', 'Email.MailRelay': 'infrastructure',
        'ReadModel.Composition': 'persistence', Client: 'contracts', WebApi: 'api',
        'Web.Api': 'api', Initializer: 'host', JobManager: 'host', 'Telegram.Bot': 'host',
        Results: 'domain', Mediator: 'application', Testing: 'tests', Analyzers: 'tooling',
        'Development.Mcp': 'tooling', 'LlmWiki.RoslynExtractor': 'wiki',
        'LlmWiki.ContractReferenceExtractor': 'wiki', 'LlmWiki.SqliteReader': 'wiki' };
      const suffix = Object.keys(suffixRoles).sort((a, b) => b.length - a.length)
        .find(candidate => role === candidate || role.endsWith(`.${candidate}`));
      layer = /Tests?$/.test(role) ? 'tests' : suffixRoles[suffix];
    }
    return [{ project: normalized, root: normalized.slice(0, normalized.lastIndexOf('/') + 1), module: owner,
      layer: layer ?? 'unknown', role }];
  }).sort((a, b) => b.root.length - a.root.length || a.project.localeCompare(b.project));
}

export function projectOwnership(path, projects) {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  return projects.find(project => normalized.startsWith(project.root.toLowerCase()));
}

// A resolver belongs to one inventory pass. Preserve first-match order and the
// original project objects without retaining a cache across project moves.
export function createProjectOwnershipResolver(projects) {
  // Insert in priority order. An earlier prefix already owns every descendant.
  // A more specific prefix inserted before its parent keeps its own subtree.
  const root = { children: new Map() };
  for (const project of projects) {
    const prefix = project.root.toLowerCase();
    let node = root;
    for (let i = 0; i < prefix.length && !node.project; i++) {
      const key = prefix[i];
      let child = node.children.get(key);
      if (!child) {
        child = { children: new Map() };
        node.children.set(key, child);
      }
      node = child;
    }
    node.project ??= project;
  }
  const owners = new Map();
  return path => {
    if (owners.has(path)) return owners.get(path);
    const normalized = path.replaceAll('\\', '/').toLowerCase();
    let node = root;
    let owner = node.project;
    for (let i = 0; i < normalized.length; i++) {
      node = node.children.get(normalized[i]);
      if (!node) break;
      if (node.project) owner = node.project;
    }
    owners.set(path, owner);
    return owner;
  };
}

export function inspectProjectionOwnership(database, projects, repair = false) {
  const resolveOwner = createProjectOwnershipResolver(projects);
  // FTS5 stores our path in the third content column. Read it directly only
  // for that layout. A feature's own path can be stale during a repair.
  const stored = database.prepare(`SELECT 1 FROM pragma_table_list('context_search_content')
    WHERE type='shadow' AND EXISTS (SELECT 1 FROM pragma_table_info('context_search') WHERE cid=2 AND name='path')
      AND EXISTS (SELECT 1 FROM pragma_table_info('context_search_content') WHERE name='c2')`).get();
  const query = database.prepare(`SELECT search.rowid id, search.${stored ? 'c2' : 'path'} path,
      features.context_rowid featureId, features.module, features.layer
    FROM ${stored ? 'context_search_content' : 'context_search'} search
    LEFT JOIN context_search_features features ON features.context_rowid = search.rowid`);
  query.setReturnArrays?.(true);
  const rows = query.setReturnArrays ? query.all()
    : query.all().map(row => [row.id, row.path, row.featureId, row.module, row.layer]);
  // Reuse the ownership scan. Exactly one joined feature per dense search id
  // and no extra feature rows prove that there are no gaps, duplicates or orphans.
  // Unordered or damaged data still receives the full diagnostic scan.
  const complete = rows.every((row, index) => row[0] === index + 1 && row[2] === row[0])
    && database.prepare('SELECT COUNT(*) count FROM context_search_features').get().count === rows.length;
  const findings = complete ? [] : inspectProjectionCompleteness(database);
  for (const project of projects.filter(project => project.layer === 'unknown')) {
    findings.push({ kind: 'unknown-project-role', path: project.project, role: project.role,
      repairable: false, action: 'Define the architectural role from the owning project guide; add its classification and regression before rebuilding.' });
  }
  const repairs = [];
  const fingerprintRows = [];
  const byPath = new Map();
  for (const [id, path, , module, layer] of rows) {
    const owner = resolveOwner(path);
    const known = owner && owner.layer !== 'unknown';
    let group = byPath.get(path);
    if (!group) byPath.set(path, group = []);
    const row = repair && known ? [path, owner.module, owner.layer] : [path, module, layer];
    group.push(row);
    fingerprintRows.push(row);
    if (!known || module === null || layer === null || (module === owner.module && layer === owner.layer)) continue;
    repairs.push({ id, module: owner.module, layer: owner.layer });
    findings.push({ kind: 'projection-ownership-drift', path, project: owner.project,
      actual: { module, layer }, expected: { module: owner.module, layer: owner.layer },
      repairable: true, action: 'Rebuild derived ownership from the current project identity.' });
  }
  if (repair && repairs.length > 0) {
    // A graph refresh owns the outer transaction and can still roll back on
    // source drift. A standalone repair owns just this savepoint.
    database.exec('SAVEPOINT graph_ownership');
    try {
      const update = database.prepare('UPDATE context_search_features SET module = ?, layer = ? WHERE context_rowid = ?');
      for (const row of repairs) update.run(row.module, row.layer, row.id);
      database.exec('RELEASE graph_ownership');
    } catch (error) {
      database.exec('ROLLBACK TO graph_ownership; RELEASE graph_ownership');
      throw error;
    }
  }
  // Sort each distinct path once. Canonically equivalent Unicode strings may
  // collate equally despite different spellings. Keep their original interleaving.
  let ties = false;
  const ordered = [...byPath.keys()].sort((a, b) => {
    const order = a.localeCompare(b);
    if (order === 0) ties = true;
    return order;
  });
  if (ties) {
    fingerprintRows.sort((a, b) => a[0].localeCompare(b[0]));
  } else {
    let i = 0;
    for (const path of ordered) for (const row of byPath.get(path)) fingerprintRows[i++] = row;
  }
  return { checkedProjects: projects.length, checkedRecords: rows.length, findingCount: findings.length,
    fingerprint: createHash('sha256').update(JSON.stringify(fingerprintRows)).digest('hex'),
    repairedRecords: repair ? repairs.length : 0, unresolvedCount: findings.length - (repair ? repairs.length : 0),
    findings };
}

// Physical SQLite integrity and a source fingerprint cannot prove that every
// derived record exists. Rebuild the complete projection rather than inventing
// only module/layer and leaving role, test status or identity absent.
export function inspectProjectionCompleteness(database) {
  const findings = [];
  for (const row of database.prepare(`SELECT search.rowid id, search.path, COUNT(features.context_rowid) count
    FROM context_search search LEFT JOIN context_search_features features ON features.context_rowid = search.rowid
    GROUP BY search.rowid HAVING COUNT(features.context_rowid) <> 1`).all()) {
    findings.push({ kind: row.count === 0 ? 'missing-projection-features' : 'duplicate-projection-features',
      path: row.path, recordId: row.id, repairable: true, action: 'Rebuild the complete search projection.' });
  }
  for (const row of database.prepare(`SELECT features.context_rowid id FROM context_search_features features
    LEFT JOIN context_search search ON search.rowid = features.context_rowid WHERE search.rowid IS NULL`).all()) {
    findings.push({ kind: 'orphan-projection-features', path: '', recordId: row.id,
      repairable: true, action: 'Rebuild the complete search projection.' });
  }
  return findings;
}
