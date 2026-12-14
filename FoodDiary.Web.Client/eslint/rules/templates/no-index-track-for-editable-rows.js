/* eslint-disable @typescript-eslint/explicit-function-return-type -- ESLint local rule is JavaScript and operates on template AST shapes. */
function owningLoop(node) {
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.type === 'ForLoopBlockEmpty') {
            return null;
        }
        if (parent.type === 'ForLoopBlock') {
            return parent;
        }
    }
    return null;
}

function tracksIndex(loop) {
    let key = loop.trackBy?.ast;
    while (key?.type === 'ParenthesizedExpression') {
        key = key.expression;
    }
    return (
        key?.type === 'PropertyRead' &&
        key.receiver.type === 'ImplicitReceiver' &&
        loop.contextVariables.some(variable => variable.value === '$index' && variable.name === key.name)
    );
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            unstableRow:
                'Track editable or draggable rows by a stable row ID or form field so state follows the row when its position changes.',
        },
    },
    create(context) {
        const reported = new WeakSet();
        function checkRow(attribute) {
            if (attribute.keySpan.toString() !== attribute.name) {
                return;
            }
            const loop = owningLoop(attribute);
            if (!loop || reported.has(loop) || !tracksIndex(loop)) {
                return;
            }
            reported.add(loop);
            const { start, end } = loop.trackBy.sourceSpan;
            context.report({
                loc: { start: context.sourceCode.getLocFromIndex(start), end: context.sourceCode.getLocFromIndex(end) },
                messageId: 'unstableRow',
            });
        }

        return {
            'TextAttribute[name="cdkDrag"]': checkRow,
            'BoundAttribute[name="cdkDrag"]': checkRow,
            'BoundAttribute[name="formField"]': checkRow,
        };
    },
};
