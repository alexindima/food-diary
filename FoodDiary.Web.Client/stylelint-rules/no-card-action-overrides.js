import stylelint from 'stylelint';

import { hasDeclarations } from './has-declarations.js';

const ruleName = 'food-diary/no-card-action-overrides';
const messages = stylelint.utils.ruleMessages(ruleName, {
    tinted: 'Use `cardAction="tinted"` instead of copying the tinted card button palette.',
    footer: 'Set layout on `fdUiCardFooter` and `fdUiCardDivider` instead of overriding shared footer styles.',
});

const tinted = new Map([
    ['--fd-button-outline-background-default', 'var(--fd-bg-brand-tint)'],
    ['--fd-button-outline-border-default', 'transparent'],
    ['--fd-button-font-weight', 'var(--fd-font-weight-semibold)'],
]);
const footerSelector = /\.fd-ui-card-footer(?:--|(?![\w-]))|\[fdUiCardFooter[=\]]/i;
const layout =
    /^(?:display|gap|column-gap|row-gap|align-items|justify-content|flex-direction|flex-wrap|grid-template-columns|(?:border|padding|margin)-(?:top|block-start))$/;

// Skip media wrappers, but do not treat the footer's descendants as the footer itself.
function targetsFooter(declaration) {
    for (let parent = declaration.parent; parent; parent = parent.parent) {
        if (parent.type !== 'rule') {
            continue;
        }
        const targets = parent.selectors.map(selector => selector.split(/[\s>+~]/).at(-1));
        if (targets.some(target => footerSelector.test(target))) {
            return true;
        }
        if (!targets.some(target => target.startsWith('&'))) {
            return false;
        }
    }
    return false;
}

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        if (hasDeclarations(rule, tinted)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.tinted });
        }
    });
    root.walkDecls(layout, node => {
        if (targetsFooter(node)) {
            stylelint.utils.report({ ruleName, result, node, message: messages.footer });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
