/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import { relative, resolve } from 'node:path';

export function filePath(context) {
    return relative(context.cwd, resolve(context.cwd, context.physicalFilename)).replaceAll('\\', '/');
}

export function classDeclaration(context, node) {
    return context.sourceCode.parserServices.esTreeNodeToTSNodeMap.get(node);
}
