/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
import { getLintFilename } from './lint-filename.js';

const presentationFilePattern =
    /(?:^|\/)(?:src\/app\/(?:components\/shared|shared\/dialogs|features\/[^/]+\/(?:components|dialogs|pages))|projects\/fooddiary-admin\/src\/app\/features\/[^/]+\/(?:components|dialogs|pages))\/.+\.ts$/;

export const isPresentationFile = context => {
    const fileName = getLintFilename(context);

    return !/\.(?:spec|stories)\.ts$/.test(fileName) && presentationFilePattern.test(fileName);
};
