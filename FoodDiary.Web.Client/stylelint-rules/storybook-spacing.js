import { Input, Root, stringify } from 'postcss';
import stylelint from 'stylelint';

import { primitiveSpacing } from './design-token-values.js';

// Only scan token names. Keep the host language opaque to CSS formatters, including --fix.
export const storySyntax = {
    stringify,
    parse(source, options) {
        const input = new Input(source, options);
        return new Root({ source: { input, start: { line: 1, column: 1, offset: 0 } }, raws: { after: input.css } });
    },
};

const ruleName = 'food-diary/storybook-spacing';
const messages = stylelint.utils.ruleMessages(ruleName, {
    rejected: value => `Use a shared spacing role instead of ${value} in Storybook.`,
});
const spacingName = /(?:\bfd-gap-|--fd-space-)[\w-]+/g;
const centered = 'calc(var(--fd-space-xxl) + var(--fd-space-lg))';
const hintPadding = new Map([
    ...['Default', 'Top', 'Bottom', 'Left', 'Right', 'WithHtml', 'SanitizedHtml'].map(name => [name, centered]),
    ['AllPositions', 'calc(var(--fd-space-xxl) * 2)'],
    ['ViewportEdges', 'var(--fd-space-xs)'],
]);

// Only the outer wrapper of these stories reserves room for overlay positioning.
function hintClearances(input) {
    const allowed = new Set();
    if (!input.file?.replaceAll('\\', '/').endsWith('/projects/fd-ui-kit/src/lib/hint/fd-ui-hint.stories.ts')) {
        return allowed;
    }
    for (const story of input.css.matchAll(/^export const (\w+)\b/gm)) {
        const value = hintPadding.get(story[1]);
        if (!value) {
            continue;
        }
        const start = input.css.indexOf('template:', story.index);
        const end = input.css.indexOf('export const ', story.index + 1);
        if (start === -1 || (end !== -1 && start >= end)) {
            continue;
        }
        const wrapper = input.css.slice(start, input.css.indexOf('>', start));
        const padding = `padding: ${value};`;
        const offset = wrapper.indexOf(padding);
        if (offset !== -1) {
            for (const token of padding.matchAll(spacingName)) {
                allowed.add(start + offset + token.index);
            }
        }
    }
    return allowed;
}

const rule = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    const { input } = root.source;
    const allowed = hintClearances(input);
    for (const { 0: token, index } of input.css.matchAll(spacingName)) {
        if (!allowed.has(index) && primitiveSpacing.test(token.replace(/^fd-gap-/, '--fd-space-'))) {
            stylelint.utils.report({
                ruleName,
                result,
                node: root,
                index,
                endIndex: index + token.length,
                message: messages.rejected(token),
            });
        }
    }
};
rule.ruleName = ruleName;
rule.messages = messages;

export default stylelint.createPlugin(ruleName, rule);
