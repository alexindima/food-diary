export const getLintFilename = context => (context.physicalFilename ?? context.filename ?? '').replaceAll('\\', '/');
