function owningModule(path) {
  const [root, area, section, part, feature] = path.split('/').slice(0, -1);
  if (['modules', 'services', 'fooddiary.application', 'fooddiary.readmodel.composition'].includes(root)) return area;
  if (root === 'fooddiary.presentation.api' && area === 'features') return section;
  if (root === 'fooddiary.web.client' && area === 'src' && section === 'app' && part === 'features') return feature;

  const project = root === 'tests' ? area
    : area === 'tests' && ['hosts', 'platform', 'shared', 'tooling'].includes(root) ? section
      : root;
  const owner = /^(?:fooddiary\.application|fooddiary\.modules)\.([^.]+)(?:\.|$)/u.exec(project ?? '')?.[1];
  return ['abstractions', 'contracts', 'runtime', 'tests'].includes(owner) ? undefined : owner;
}

// Candidate scope is independent of score: a backend/module request must not
// silently widen to frontend files or similarly named neighboring modules.
export function traceCandidateMatchesScope(row, filters = {}) {
  const path = row.path.replaceAll('\\', '/').toLowerCase();
  const layer = (filters.layer ?? 'Auto').toLowerCase();
  if (layer === 'backend' && row.language !== 'csharp') return false;
  if (layer === 'frontend' && !['typescript', 'javascript'].includes(row.language)) return false;
  const prefix = (filters.pathPrefix ?? '').replaceAll('\\', '/').toLowerCase();
  if (prefix && !path.startsWith(prefix)) return false;
  const module = (filters.module ?? '').toLowerCase();
  return !module || owningModule(path) === module;
}
