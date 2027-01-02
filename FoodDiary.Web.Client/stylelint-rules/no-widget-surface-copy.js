import stylelint from 'stylelint';

import { cardModifiers, copiedCardPresets } from '../eslint/utils/card-presets.js';

const ruleName = 'food-diary/no-widget-surface-copy';
const messages = stylelint.utils.ruleMessages(ruleName, {
    preset: setting => `Use ${setting} on fd-ui-card instead of copying its layout properties.`,
    rejected: 'Use fd-ui-card or fdUiCardSurface for the shared card border, radius, background and shadow.',
    internal: 'Use the fd-ui-card inputs or public --fd-card-* properties instead of styling internal card classes.',
});

// A dashboard widget can have a decorative gradient. A list or admin card can
// have a flat fill and no shadow. Neither needs a second copy of the shell.
function surfaceDeclarations(rule) {
    const declarations = new Map();
    for (const node of rule.nodes) {
        if (node.type === 'decl') {
            declarations.set(node.prop, node.value.replaceAll(/\s/g, ''));
        }
    }
    return declarations;
}

function copiesSurface(rule, declarations) {
    const radius = declarations.get('border-radius');
    const background = declarations.get('background') ?? declarations.get('background-color') ?? '';
    if (!radius) {
        return false;
    }
    const border = declarations.get('border');
    const shadow = declarations.get('box-shadow');
    const cardRadius = radius === 'var(--fd-radius-card)';
    if (cardRadius && background.includes('var(--fd-bg-card-surface)') && (border || shadow)) {
        return true;
    }
    if (!/^var\(--fd-border-(?:default|strong|muted|subtle)\)$/.test(border)) {
        return false;
    }
    return copiesFlatSurface(rule, { radius, cardRadius, border, background, shadow });
}

function copiesFlatSurface(rule, { radius, cardRadius, border, background, shadow }) {
    const namedCard = rule.selectors.some(selector => /(?:^|[.&_-])(?:card|panel|tile)(?:--|$)/.test(selector));
    const neutral = background === 'var(--fd-color-white)' || /^var\(--fd-(?:bg|color)-surface(?:-raised|-solid)?\)$/.test(background);
    return (
        (cardRadius && (Boolean(shadow) || (neutral && border === 'var(--fd-border-default)'))) ||
        (namedCard && neutral && radius.startsWith('var(--fd-radius-'))
    );
}

function internal(selector) {
    if (/\.fd-ui-card(?:__|--load(?:ing|able)\b|-surface(?:--widget)?(?![\w-]))/.test(selector)) {
        return true;
    }
    return selector.matchAll(/\.(fd-ui-card--[\w-]+)/g).some(([, name]) => cardModifiers.has(name));
}

function selectsCardPart(rule) {
    if (internal(rule.selector)) {
        return true;
    }
    // Include Sass BEM suffixes such as .fd-ui-card { &__content { ... } }.
    if (/&(?:__|--load(?:ing|able)|--layout-|--density-|-surface)/.test(rule.selector)) {
        for (let ancestor = rule.parent; ancestor; ancestor = ancestor.parent) {
            if (ancestor.type === 'rule') {
                return ancestor.selectors.some(selector => internal(rule.selector.replaceAll('&', selector)));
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
        const declarations = surfaceDeclarations(rule);
        for (const { setting } of copiedCardPresets(declarations)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.preset(setting) });
        }
        if (copiesSurface(rule, declarations)) {
            stylelint.utils.report({ ruleName, result, node: rule, message: messages.rejected });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
