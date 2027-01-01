import stylelint from 'stylelint';

import { targetsSelector } from './targets-selector.js';

const ruleName = 'food-diary/no-empty-state-overrides';
const messages = stylelint.utils.ruleMessages(ruleName, {
    layout: 'Use the shared fd-ui-empty-state layout. Set appearance="card" and inlineAction for a responsive action.',
});

const state = /(?:^|\.)fd-ui-empty-state(?:__|--|(?![\w-]))/;
const cardOrPart = /(?:^|\.)fd-ui-empty-state(?:__|--card\b|\[appearance=["']?card["']?\])/;
const geometry =
    /^(?:display|(?:row-|column-)?gap|grid-template|align-items|justify-content|flex-direction|flex-wrap|(?:min-|max-)?(?:height|block-size|width|inline-size)|padding)(?:$|-)/;

const ruleFunction = enabled => (root, result) => {
    if (!enabled) {
        return;
    }
    root.walkDecls(geometry, node => {
        // Ordinary empty states may opt out of padding inside an already padded surface.
        if (targetsSelector(node, node.prop.startsWith('padding') ? cardOrPart : state)) {
            stylelint.utils.report({ ruleName, result, node, message: messages.layout });
        }
    });
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;

export default stylelint.createPlugin(ruleName, ruleFunction);
export { ruleName };
