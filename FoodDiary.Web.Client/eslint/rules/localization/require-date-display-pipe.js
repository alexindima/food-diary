/* eslint-disable @typescript-eslint/explicit-function-return-type -- ESLint local rule is JavaScript and operates on template AST shapes. */
const dateField =
    /^(?:date|dateTime|timestamp|now|today|\w+(?:Date|DateTime|Timestamp|Utc)|(?:created|updated|modified|published|saved|received|sent|registered|started|completed|scheduled|reviewed|expires|ends)(?:At|On))$/;
const datePipes = new Set(['adminCalendarDate', 'adminUtcDateTime', 'calendarDate', 'userDateTime', 'date', 'localizedDate']);
const textBindings = new Set(['aria-description', 'aria-label', 'aria-valuetext', 'innerText', 'placeholder', 'textContent', 'title']);
const valueOperators = new Set(['??', '||', '+']);

function readDateName({ name }) {
    return dateField.test(name) ? name : undefined;
}

function readDateKey({ key }) {
    return typeof key.value === 'string' && dateField.test(key.value) ? key.value : undefined;
}

function readSignal({ args, receiver }) {
    // Calls with arguments may deliberately produce a display label.
    return args.length === 0 ? findUnformattedDate(receiver) : undefined;
}

function readVisibleBinary({ operation, left, right }) {
    if (valueOperators.has(operation)) {
        return findUnformattedDate(left) ?? findUnformattedDate(right);
    }
    return operation === '&&' ? findUnformattedDate(right) : undefined;
}

function readPipe({ name, exp, args }) {
    return datePipes.has(name) ? undefined : (findUnformattedDate(exp) ?? args.map(findUnformattedDate).find(Boolean));
}

function readExpressions({ expressions }) {
    return expressions.map(findUnformattedDate).find(Boolean);
}

const dateReaders = new Map([
    ['ASTWithSource', ({ ast }) => findUnformattedDate(ast)],
    ['PropertyRead', readDateName],
    ['SafePropertyRead', readDateName],
    ['KeyedRead', readDateKey],
    ['SafeKeyedRead', readDateKey],
    ['Interpolation', readExpressions],
    ['TemplateLiteral', readExpressions],
    ['LiteralArray', readExpressions],
    ['ParenthesizedExpression', ({ expression }) => findUnformattedDate(expression)],
    ['NonNullAssert', ({ expression }) => findUnformattedDate(expression)],
    ['Call', readSignal],
    ['SafeCall', readSignal],
    ['Conditional', ({ trueExp, falseExp }) => findUnformattedDate(trueExp) ?? findUnformattedDate(falseExp)],
    ['Binary', readVisibleBinary],
    ['LiteralMap', ({ values }) => values.map(findUnformattedDate).find(Boolean)],
    ['BindingPipe', readPipe],
]);

function findUnformattedDate(expression) {
    return dateReaders.get(expression?.type)?.(expression);
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Use application date pipes for human-readable date and time bindings.' },
        schema: [{ enum: ['admin', 'diary'] }],
        messages: {
            pipeRequired: 'Format {{name}} with {{pipes}} before displaying it.',
            wrongPipe: 'Use {{pipes}} instead of the {{name}} pipe in this application.',
        },
    },
    create(context) {
        const allowed = context.options[0] === 'admin' ? ['adminUtcDateTime', 'adminCalendarDate'] : ['userDateTime', 'calendarDate'];
        const pipes = allowed.join(' or ');

        function checkTextBinding(node) {
            const name = findUnformattedDate(node.value);
            if (name !== undefined) {
                context.report({ node, messageId: 'pipeRequired', data: { name, pipes } });
            }
        }

        return {
            BoundText: checkTextBinding,
            BoundAttribute(node) {
                if (textBindings.has(node.name)) {
                    checkTextBinding(node);
                }
            },
            BindingPipe(node) {
                if (datePipes.has(node.name) && !allowed.includes(node.name)) {
                    context.report({ node, messageId: 'wrongPipe', data: { name: node.name, pipes } });
                }
            },
        };
    },
};
