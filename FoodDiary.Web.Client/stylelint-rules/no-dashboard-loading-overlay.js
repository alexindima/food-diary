import stylelint from 'stylelint';

const ruleName = 'food-diary/no-dashboard-loading-overlay';
const messages = stylelint.utils.ruleMessages(ruleName, {
    rejected: 'Keep loaded content visible during refresh. Use the loading feedback of the card or group.',
});

// Keep declarations from nested rules separate. Editing controls can still cover their own preview.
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

const ruleFunction = (enabled, options) => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        const loading = /(?:^|[.#&_-])(?:loading|refresh(?:ing)?|pending|loader)(?![\w-])|\[aria-busy\b/.test(rule.selector);
        const overlay = /(?:^|[.#&_-])(?:loading|refresh(?:ing)?)[_-](?:overlay|mask|backdrop)(?![\w-])/.test(rule.selector);
        if (overlay || ((loading || !options?.loadingOnly) && coversPage(rule))) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
