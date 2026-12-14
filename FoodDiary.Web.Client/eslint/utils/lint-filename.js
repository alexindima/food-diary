/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
export const getLintFilename = context => (context.physicalFilename ?? context.filename ?? '').replaceAll('\\', '/');
