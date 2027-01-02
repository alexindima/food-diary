import { getLintFilename } from '../../utils/lint-filename.js';
import { isPageSource, pageThemeViolation } from '../../utils/page-theme.js';
import { getTemplateAttributes, getTemplateLayoutNames } from '../../utils/template-attributes.js';

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep static and bound page styles within the public component contracts.' },
        schema: [],
        messages: {
            theme: 'Page styles inherit "{{name}}" from the theme. Use a component input or a local layout property.',
            button: 'The UI kit does not expose "{{name}}". Use an existing button variant or property.',
        },
    },
    create(context) {
        if (!isPageSource(getLintFilename(context))) {
            return {};
        }
        return {
            Element(node) {
                for (const attribute of getTemplateAttributes(node)) {
                    for (const name of getTemplateLayoutNames(attribute, 'style')) {
                        const messageId = pageThemeViolation(name);
                        if (messageId) {
                            context.report({ node: attribute, messageId, data: { name } });
                        }
                    }
                }
            },
        };
    },
};
