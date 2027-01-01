import stylelint from 'stylelint';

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
        // Only a complete surface on a single selector counts. Nested selectors and gradient variants own their styles.
        const matches = new Set();
        for (const node of rule.nodes) {
            if (node.type === 'decl' && surface.has(node.prop) && surface.get(node.prop) === node.value.replaceAll(/\s/g, '')) {
                matches.add(node.prop);
            }
        }
        if (matches.size === surface.size) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
