import stylelint from 'stylelint';

import { invalidReference, isAppSource, isPageSource, pageLayoutTokens, themeViolation } from '../eslint/utils/page-theme.js';

const ruleName = 'food-diary/no-page-theme-overrides';
const messages = stylelint.utils.ruleMessages(ruleName, {
    theme: name => `Inherit "${name}" from the theme. Use a component variant or a local layout property.`,
    button: name => `The UI kit does not expose "${name}". Use an existing button variant or property.`,
    unused: name => `Unknown UI kit property "${name}". Use a supported token or component input.`,
});

const ruleFunction = (enabled, options) => (root, result) => {
    const file = root.source.input.file;
    if (!enabled || !isAppSource(file)) {
        return;
    }
    const isPage = isPageSource(file);
    root.walkDecls(node => {
        const name = invalidReference(node.value);
        if (name) {
            stylelint.utils.report({ ruleName, result, node, message: messages.unused(name) });
        }
        // Page layout has its own property-disallowed-list, including the public guest shell.
        if (!node.prop.startsWith('--fd-') || pageLayoutTokens.includes(node.prop) || options?.allow?.includes(node.prop)) {
            return;
        }
        const violation = themeViolation(node.prop, isPage);
        if (violation) {
            stylelint.utils.report({ ruleName, result, node, message: messages[violation](node.prop) });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
