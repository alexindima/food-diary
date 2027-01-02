import stylelint from 'stylelint';

import { isPageSource, pageLayoutTokens, pageThemeViolation } from '../eslint/utils/page-theme.js';

const ruleName = 'food-diary/no-page-theme-overrides';
const messages = stylelint.utils.ruleMessages(ruleName, {
    theme: name => `Inherit "${name}" from the theme. Use a component variant or a local layout property.`,
    button: name => `The UI kit does not expose "${name}". Use an existing button variant or property.`,
});

const ruleFunction = (enabled, options) => (root, result) => {
    if (!enabled || !isPageSource(root.source.input.file)) {
        return;
    }
    root.walkDecls(/^--fd-/, node => {
        // Page layout has its own property-disallowed-list, including the public guest shell.
        if (pageLayoutTokens.includes(node.prop) || options?.allow?.includes(node.prop)) {
            return;
        }
        const violation = pageThemeViolation(node.prop);
        if (violation) {
            stylelint.utils.report({ ruleName, result, node, message: messages[violation](node.prop) });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
