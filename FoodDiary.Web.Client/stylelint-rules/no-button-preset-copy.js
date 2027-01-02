import stylelint from 'stylelint';

import { hasDeclarations } from './has-declarations.js';

const ruleName = 'food-diary/no-button-preset-copy';
const messages = stylelint.utils.ruleMessages(ruleName, {
    preset: name => `Use appearance="${name}" on fd-ui-button. Keep layout on the surrounding element.`,
});

// A local width, a selected color or a mobile override alone is valid.
// Match the repeated declarations together, never across nested selectors.
const presets = [
    [
        'thumbnail',
        new Map([
            ['--fd-button-height', '100%'],
            ['--fd-button-height-explicit', '100%'],
            ['--fd-button-width', '100%'],
            ['--fd-button-min-width', '0'],
            ['--fd-button-padding-x', '0'],
            ['--fd-button-transform-hover', 'none'],
            ['--fd-button-transform-active', 'none'],
        ]),
    ],
    [
        'remove-icon',
        new Map([
            ['--fd-button-background-hover', 'transparent'],
            ['--fd-button-background-active', 'transparent'],
            ['--fd-button-border-default', 'transparent'],
            ['--fd-button-text-hover', 'var(--fd-color-danger)'],
            ['--fd-button-text-active', 'var(--fd-color-danger)'],
            ['--fd-button-shadow-hover', 'var(--fd-shadow-none)'],
        ]),
    ],
    [
        'inline-action',
        new Map([
            ['--fd-button-text-padding-x', '0'],
            ['--fd-button-secondary-text-background-default', 'transparent'],
            ['--fd-button-secondary-text-background-hover', 'transparent'],
            ['--fd-button-secondary-text-background-active', 'transparent'],
            ['--fd-button-secondary-text-border-default', 'transparent'],
            ['--fd-button-shadow-default', 'var(--fd-shadow-none)'],
        ]),
    ],
];

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkRules(rule => {
        for (const [name, properties] of presets) {
            if (rule.nodes.length >= properties.size && hasDeclarations(rule, properties)) {
                stylelint.utils.report({ ruleName, result, node: rule, message: messages.preset(name) });
            }
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
