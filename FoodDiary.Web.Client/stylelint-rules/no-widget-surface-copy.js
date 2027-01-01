import stylelint from 'stylelint';

import { hasDeclarations } from './has-declarations.js';

const ruleName = 'food-diary/no-widget-surface-copy';
const messages = stylelint.utils.ruleMessages(ruleName, {
    rejected: 'Use fd-ui-card or fdUiCardSurface for the shared card border, radius, background and shadow.',
    internal: 'Use the fd-ui-card inputs or public --fd-card-* properties instead of styling internal card classes.',
});

const surface = (border, shadow) =>
    new Map([
        ['border', `var(--fd-border-${border})`],
        ['border-radius', 'var(--fd-radius-card)'],
        ['background', 'var(--fd-bg-card-surface)'],
        ['box-shadow', `var(--fd-shadow-${shadow})`],
    ]);
const widget = surface('strong', 'lg');
const standard = surface('default', 'sm');
const internal = /\.fd-ui-card(?:__|--load(?:ing|able)\b|--layout-frame(?![\w-])|-surface(?:--widget)?(?![\w-]))/;

function selectsCardPart(rule) {
    if (internal.test(rule.selector)) {
        return true;
    }
    // Include Sass BEM suffixes such as .fd-ui-card { &__content { ... } }.
    if (/&(?:__|--load(?:ing|able)|--layout-frame|-surface)/.test(rule.selector)) {
        for (let ancestor = rule.parent; ancestor; ancestor = ancestor.parent) {
            if (ancestor.type === 'rule') {
                return ancestor.selectors.some(selector => internal.test(rule.selector.replaceAll('&', selector)));
            }
        }
    }
    return false;
}

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        if (selectsCardPart(rule)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.internal });
        }
        if (hasDeclarations(rule, widget) || hasDeclarations(rule, standard)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
