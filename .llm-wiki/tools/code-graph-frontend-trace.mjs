import { posix } from 'node:path';

function appRoot(path) {
  return path.match(/^FoodDiary\.Web\.Client\/(?:src\/app|projects\/fooddiary-admin\/src\/app)(?=\/)/)?.[0];
}

function featureRoot(path) {
  const root = appRoot(path);
  const feature = root && path.slice(root.length).match(/^\/features\/[^/]+(?=\/)/)?.[0];
  return feature ? `${root}${feature}` : undefined;
}

const dependencyRoles = new Set(['Component', 'Facade', 'Service', 'ApiClient']);
const identity = ({ path, name }) => `${path}\0${name}`;
const routeIdentity = ({ source, line }) => `${source}\0${line}`;

export function createFrontendTraceSourceReader(ts, getDocument, symbols, routes) {
  const symbolsByIdentity = new Map(symbols.map(({ value }) => [identity(value), value]));
  const knownPaths = new Set([...symbols.map(({ value }) => value.path), ...routes.map(({ value }) => value.source)]);
  const files = new Map();
  const imports = new Map();
  const routeRows = new Map(routes.map((item) => [routeIdentity(item.value), item]));
  const parsedRoutes = new Map();
  const lazyParents = new Map();

  function relativeSourcePath(path, specifier) {
    if (!specifier?.startsWith('./') && !specifier?.startsWith('../')) return undefined;
    const modulePath = posix.normalize(posix.join(posix.dirname(path), specifier));
    return [modulePath, `${modulePath.replace(/\.js$/u, '')}.ts`, `${modulePath}/index.ts`].find((candidate) => knownPaths.has(candidate));
  }

  function sourceFile(path) {
    if (!ts) return undefined;
    if (!files.has(path)) {
      const source = getDocument(path);
      files.set(path, source === null ? undefined : ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true));
    }
    return files.get(path);
  }

  function namedImports(path) {
    if (imports.has(path)) return imports.get(path);
    const result = new Map();
    for (const statement of sourceFile(path)?.statements ?? []) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.importClause?.isTypeOnly) continue;
      const targetPath = relativeSourcePath(path, statement.moduleSpecifier.text);
      const bindings = statement.importClause?.namedBindings;
      if (!targetPath || !bindings || !ts.isNamedImports(bindings)) continue;
      for (const binding of bindings.elements) {
        if (!binding.isTypeOnly) result.set(binding.name.text, { path: targetPath, name: (binding.propertyName ?? binding.name).text });
      }
    }
    imports.set(path, result);
    return result;
  }

  function dependencies(symbol, allowFeatureDependencies) {
    const root = appRoot(symbol.path);
    const feature = allowFeatureDependencies && featureRoot(symbol.path);
    return [...namedImports(symbol.path).values()]
      .map((binding) => symbolsByIdentity.get(identity(binding)))
      .filter((candidate) => candidate && dependencyRoles.has(candidate.role)
        && ((feature && featureRoot(candidate.path) === feature) || (root && /^Ai/iu.test(candidate.name) && appRoot(candidate.path) === root)));
  }

  function property(node, name) {
    return node.properties.find((item) => ts.isPropertyAssignment(item)
      && (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) && item.name.text === name);
  }

  function unwrap(node) {
    while (node && ts.isParenthesizedExpression(node)) node = node.expression;
    return node;
  }

  function callbackExpression(node) {
    if (!node || (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node))) return undefined;
    if (!ts.isBlock(node.body)) return unwrap(node.body);
    if (node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0])) return unwrap(node.body.statements[0].expression);
    return undefined;
  }

  function lazyBinding(path, loader) {
    let call = callbackExpression(loader);
    let name;
    if (call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'then') {
      const callback = call.arguments[0];
      const selected = callbackExpression(callback);
      const parameter = callback?.parameters?.[0]?.name;
      if (!selected || !parameter || !ts.isIdentifier(parameter) || !ts.isPropertyAccessExpression(selected)
        || !ts.isIdentifier(selected.expression) || selected.expression.text !== parameter.text) return undefined;
      name = selected.name.text;
      call = unwrap(call.expression.expression);
    }
    if (!call || !ts.isCallExpression(call) || call.expression.kind !== ts.SyntaxKind.ImportKeyword
      || !call.arguments[0] || !ts.isStringLiteral(call.arguments[0])) return undefined;
    const targetPath = relativeSourcePath(path, call.arguments[0].text);
    return targetPath ? { path: targetPath, name } : undefined;
  }

  function exportedRouteArrays(file) {
    const declarations = new Map();
    const exported = new Map();
    for (const statement of file.statements) {
      if (ts.isVariableStatement(statement)) {
        const isExported = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
          declarations.set(declaration.name.text, declaration.initializer);
          if (isExported) exported.set(declaration.name.text, declaration.name);
        }
      } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
        exported.set('default', statement.expression);
      } else if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && !statement.isTypeOnly
        && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const binding of statement.exportClause.elements) {
          if (!binding.isTypeOnly) exported.set(binding.name.text, binding.propertyName ?? binding.name);
        }
      }
    }

    const arrays = new Map();
    for (const [name, binding] of exported) {
      let expression = unwrap(binding);
      const seen = new Set();
      while (expression && !seen.has(expression)) {
        if (ts.isArrayLiteralExpression(expression)) {
          if (!arrays.has(expression)) arrays.set(expression, new Set());
          arrays.get(expression).add(name);
          break;
        }
        seen.add(expression);
        if (ts.isIdentifier(expression)) expression = unwrap(declarations.get(expression.text));
        else if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) expression = unwrap(expression.expression);
        else break;
      }
    }
    return arrays;
  }

  for (const path of new Set(routes.map(({ value }) => value.source))) {
    const file = sourceFile(path);
    if (!file) continue;
    const exportsByArray = exportedRouteArrays(file);
    function visit(node, parents, routeExports) {
      routeExports = exportsByArray.get(node) ?? routeExports;
      const pathProperty = ts.isObjectLiteralExpression(node) && property(node, 'path');
      const segment = pathProperty?.initializer;
      if (!segment || !ts.isStringLiteral(segment)) {
        if (pathProperty) return;
        ts.forEachChild(node, (child) => visit(child, parents, routeExports));
        return;
      }
      const line = file.getLineAndCharacterOfPosition(pathProperty.getStart(file)).line + 1;
      const item = routeRows.get(routeIdentity({ source: path, line }));
      if (!item || item.value.path !== segment.text) return;
      const chain = [...parents, item];
      const direct = property(node, 'component')?.initializer;
      const component = direct && ts.isIdentifier(direct)
        ? namedImports(path).get(direct.text)
        : lazyBinding(path, property(node, 'loadComponent')?.initializer);
      const child = lazyBinding(path, property(node, 'loadChildren')?.initializer);
      const childPath = child?.path;
      parsedRoutes.set(routeIdentity(item.value), { chain, component, childPath, routeExports });
      if (childPath && appRoot(childPath) === appRoot(path)) {
        if (!lazyParents.has(childPath)) lazyParents.set(childPath, []);
        lazyParents.get(childPath).push({ path, chain, routeExports, childExport: child.name ?? 'default' });
      }
      const children = property(node, 'children')?.initializer;
      if (children && ts.isArrayLiteralExpression(children)) visit(children, chain, routeExports);
    }
    visit(file, []);
  }

  function mountedChains(path, localChain, routeExports, visited = new Set()) {
    if (visited.has(path) || visited.size >= 6) return [];
    if (path === `${appRoot(path)}/app.routes.ts`) return [localChain];
    const next = new Set([...visited, path]);
    return (lazyParents.get(path) ?? [])
      .filter((parent) => routeExports?.has(parent.childExport))
      .flatMap((parent) => mountedChains(parent.path, parent.chain, parent.routeExports, next)
        .map((chain) => [...chain, ...localChain]));
  }

  function routesForSymbol(target, relatedPaths) {
    const directRoutes = [];
    for (const { chain, component, routeExports } of parsedRoutes.values()) {
      if (!component || identity(component) !== identity(target)) continue;
      const leaf = chain.at(-1).value;
      const mounted = mountedChains(leaf.source, chain, routeExports);
      for (const evidenceChain of mounted.length ? mounted : [chain]) {
        directRoutes.push({
          rows: evidenceChain.map(({ row }) => row),
          value: {
            ...leaf,
            path: evidenceChain.map(({ value }) => value.path).filter(Boolean).join('/'),
            evidence: mounted.length ? 'route-component' : 'route-component-local',
            routeChain: evidenceChain.map(({ value }) => value),
          },
        });
      }
    }
    if (directRoutes.length) return directRoutes;

    const features = new Set(relatedPaths.map(featureRoot).filter(Boolean));
    return routes.filter(({ value }) => {
      const childPath = parsedRoutes.get(routeIdentity(value))?.childPath;
      const root = appRoot(value.source);
      return features.has(featureRoot(value.source)) || (childPath && features.has(featureRoot(childPath)))
        || (value.source === `${root}/app.routes.ts` && features.has(`${root}/features/${value.path}`));
    }).map(({ row, value }) => ({ rows: [row], value: { ...value, evidence: 'feature-scope' } }));
  }

  return { dependencies, namedImports, routesForSymbol };
}
