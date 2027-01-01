import { getTemplateAttributes, getTemplateLayoutNames, hasTemplateAttribute } from '../../utils/template-attributes.js';

const headerModifiers = new Set(['fd-card-action-heading', 'fd-card-stacked-heading']);
const headerLayout = new Set(['fd-row', 'fd-align-center', 'fd-justify-between']);
const iconTitleLayout = new Set(['fd-row', 'fd-align-center', 'fd-gap-card-item']);

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep card header alignment and action spacing on the shared UI kit directives.' },
        schema: [],
        messages: {
            headerClass: 'Use `fdUiCardHeader` to control header alignment and action spacing. Remove `{{name}}`.',
            titleClass: 'Remove `{{name}}`. `fdUiCardTitle` applies the shared title style.',
        },
    },
    create(context) {
        return {
            Element(node) {
                const header = hasTemplateAttribute(node, 'fdUiCardHeader');
                const attributes = getTemplateAttributes(node);
                const title = attributes.find(attribute => attribute.name === 'fdUiCardTitle');
                for (const attribute of attributes) {
                    const classes = getTemplateLayoutNames(attribute, 'class');
                    const name = classes.find(item => headerModifiers.has(item) || (header && headerLayout.has(item)));
                    if (name) {
                        context.report({ node: attribute, messageId: 'headerClass', data: { name } });
                    }
                    const titleClass =
                        title && classes.find(item => item === 'fd-ui-card-title' || (title.value === 'icon' && iconTitleLayout.has(item)));
                    if (titleClass) {
                        context.report({ node: attribute, messageId: 'titleClass', data: { name: titleClass } });
                    }
                }
            },
        };
    },
};
