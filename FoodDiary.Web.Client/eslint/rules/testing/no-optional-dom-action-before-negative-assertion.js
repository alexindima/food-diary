/* eslint-disable @typescript-eslint/explicit-function-return-type -- Local JavaScript rules inspect the TypeScript parser's ESTree nodes. */
import { isDomQuery, isNegatedMockCall } from '../../utils/vitest-assertions.js';

function isFixtureUpdate(statement) {
    const expression = statement?.expression;
    const awaited = expression?.type === 'AwaitExpression';
    const call = awaited ? expression.argument : expression;
    return (
        call?.type === 'CallExpression' &&
        call.arguments.length === 0 &&
        call.callee.type === 'MemberExpression' &&
        call.callee.property.name === (awaited ? 'whenStable' : 'detectChanges')
    );
}

function nextExpressionAfterFixtureUpdates(statement) {
    const body = statement.parent.body;
    if (!Array.isArray(body)) {
        return;
    }
    let index = body.indexOf(statement) + 1;
    while (isFixtureUpdate(body[index])) {
        index++;
    }
    return body[index]?.expression;
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            skipped:
                'A missing element skips this action and can make the following negative assertion pass. Require the element before acting.',
        },
    },
    create(context) {
        return {
            'ExpressionStatement > ChainExpression'(node) {
                const action = node.expression.callee;
                if (!action?.optional || !['click', 'dispatchEvent', 'requestSubmit'].includes(action.property?.name)) {
                    return;
                }
                const formSubmit = action.property.name === 'requestSubmit' && action.object.property?.name === 'form';
                if (
                    (formSubmit || isDomQuery(action.object)) &&
                    isNegatedMockCall(context.sourceCode, nextExpressionAfterFixtureUpdates(node.parent))
                ) {
                    context.report({ node, messageId: 'skipped' });
                }
            },
        };
    },
};
