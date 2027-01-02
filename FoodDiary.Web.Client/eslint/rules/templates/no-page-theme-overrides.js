import { getLintFilename } from '../../utils/lint-filename.js';
import { invalidReference, isAppSource, isPageSource, themeViolation } from '../../utils/page-theme.js';
import { getTemplateAttributes, getTemplateLayoutNames } from '../../utils/template-attributes.js';

function usesSecondaryText(attributes) {
    const literal = key => {
        const value = attributes.find(item => (item.keySpan?.toString() ?? item.name) === key)?.value;
        return typeof value === 'string' ? value : value?.ast?.value;
    };
    return literal('variant') === 'secondary' && literal('fill') === 'text';
}

function checkStyles(context, attribute, isPage, secondaryText) {
    const names = getTemplateLayoutNames(attribute, 'style');
    if (names.length === 0) {
        return;
    }
    for (const name of names) {
        const messageId =
            themeViolation(name, isPage) ??
            (secondaryText && /^--fd-button-secondary-(?:background|border|text)-\w+$/.test(name) ? 'palette' : null);
        if (messageId) {
            context.report({ node: attribute, messageId, data: { name } });
        }
    }
    const name = invalidReference(attribute.value?.source ?? attribute.value);
    if (name) {
        context.report({ node: attribute, messageId: 'unused', data: { name } });
    }
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep page and component styles within the public UI kit contracts.' },
        schema: [],
        messages: {
            theme: 'Page styles inherit "{{name}}" from the theme. Use a component input or a local layout property.',
            button: 'The UI kit does not expose "{{name}}". Use an existing button variant or property.',
            unused: 'Unknown UI kit property "{{name}}". Use a supported token or component input.',
            palette: 'A secondary text button ignores "{{name}}". Use its text palette or an inline action.',
        },
    },
    create(context) {
        const file = getLintFilename(context);
        if (!isAppSource(file)) {
            return {};
        }
        const isPage = isPageSource(file);
        return {
            Element(node) {
                const attributes = getTemplateAttributes(node);
                const secondaryText = node.name === 'fd-ui-button' && usesSecondaryText(attributes);
                for (const attribute of attributes) {
                    checkStyles(context, attribute, isPage, secondaryText);
                }
            },
        };
    },
};
