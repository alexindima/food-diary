/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules use the TypeScript parser supplied by ESLint. */
import ts from 'typescript';

import { sharedComponentTemplates } from '../../utils/angular-component-templates.js';
import { classDeclaration, filePath } from '../../utils/angular-rule-context.js';
import { angularDecorator } from '../../utils/angular-source.js';

function templateUrl(component) {
    const metadata = component.arguments[0];
    if (!metadata || !ts.isObjectLiteralExpression(metadata)) {
        return;
    }
    const property = metadata.properties.find(item => ts.isPropertyAssignment(item) && item.name.text === 'templateUrl');
    if (property && ts.isStringLiteralLike(property.initializer)) {
        return property.initializer.text;
    }
    return;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: { adjacentTemplate: 'Keep the template beside its component and set templateUrl to {{expected}}.' },
    },
    create(context) {
        const path = filePath(context);
        const expected = `./${path.split('/').at(-1).replace(/\.ts$/u, '.html')}`;
        return {
            ClassDeclaration(node) {
                const component = angularDecorator(classDeclaration(context, node), 'Component');
                if (!component) {
                    return;
                }
                const template = templateUrl(component);
                if (template !== expected && (!template || template !== sharedComponentTemplates.get(path))) {
                    context.report({ node, messageId: 'adjacentTemplate', data: { expected } });
                }
            },
        };
    },
};
