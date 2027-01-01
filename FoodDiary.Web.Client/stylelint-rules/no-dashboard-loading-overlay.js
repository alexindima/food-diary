import stylelint from 'stylelint';

const ruleName = 'food-diary/no-dashboard-loading-overlay';
const messages = stylelint.utils.ruleMessages(ruleName, {
    rejected: 'Keep dashboard content visible during refresh. Use grouped card feedback instead of a page overlay.',
});

// Only dashboard page styles are scoped here. Card-local editing controls can
// still cover their own preview. Do not combine declarations of nested rules.
function coversPage(rule) {
    const values = new Map(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
    if (!['absolute', 'fixed'].includes(values.get('position'))) {
        return false;
    }
    const zero = prop => {
        const parts = values.get(prop)?.trim().split(/\s+/);
        return parts && parts.length <= 4 && parts.every(part => part === '0');
    };
    return (
        zero('inset') ||
        ['top', 'right', 'bottom', 'left'].every(zero) ||
        ['inset-inline', 'inset-block'].every(zero) ||
        (values.get('width') === '100%' && values.get('height') === '100%')
    );
}

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        if (/(?:\.dashboard|&)__refresh-overlay(?![\w-])/.test(rule.selector) || coversPage(rule)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
