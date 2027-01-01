import stylelint from 'stylelint';

import { hasDeclarations } from './has-declarations.js';

const ruleName = 'food-diary/no-widget-surface-copy';
const messages = stylelint.utils.ruleMessages(ruleName, {
    rejected: 'Use `@include mixins.widget-surface;` for the shared widget border, radius, background and shadow.',
});

const surface = new Map([
    ['border', 'var(--fd-border-strong)'],
    ['border-radius', 'var(--fd-radius-card)'],
    ['background', 'var(--fd-bg-card-surface)'],
    ['box-shadow', 'var(--fd-shadow-lg)'],
]);

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        if (hasDeclarations(rule, surface)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
