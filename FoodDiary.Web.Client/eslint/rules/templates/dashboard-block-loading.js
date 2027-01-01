import { getTemplateAttributes } from '../../utils/template-attributes.js';

const key = attribute => attribute.keySpan?.toString() ?? attribute.name;
const hasContent = child => child.type !== 'Text' || child.value.trim() !== '';

function hasBinding(node, name) {
    return node.inputs.some(
        input => key(input) === name && !['LiteralPrimitive', 'Interpolation', 'EmptyExpr'].includes(input.value.ast.type),
    );
}

function hasLazyBody(node) {
    const children = node.children.filter(hasContent);
    const [body] = children;
    return children.length === 1 && body.type === 'Template' && body.tagName === 'ng-template' && body.children.some(hasContent);
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Let dashboard blocks own the transition between the feature skeleton and the lazy card.' },
        schema: [],
        messages: {
            missingBinding: 'Bind [{{name}}] on fd-dashboard-block to provide its state and feature skeleton.',
            competingState: 'Use [state] as the only loading source on fd-dashboard-block.',
            lazyBody: 'Put the ready card inside one direct, non-empty ng-template in fd-dashboard-block.',
        },
    },
    create(context) {
        return {
            'Element[name="fd-dashboard-block"]'(node) {
                for (const name of ['state', 'loadingTemplate']) {
                    if (!hasBinding(node, name)) {
                        context.report({ node, messageId: 'missingBinding', data: { name } });
                    }
                }
                for (const attribute of getTemplateAttributes(node)) {
                    if (['initialLoading', 'isLoading', 'loading', 'aria-busy', 'attr.aria-busy'].includes(key(attribute))) {
                        context.report({ node: attribute, messageId: 'competingState' });
                    }
                }
                if (!hasLazyBody(node)) {
                    context.report({ node, messageId: 'lazyBody' });
                }
            },
        };
    },
};
