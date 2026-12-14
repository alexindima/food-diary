const noAnyCastSyntax = [
    {
        selector: 'ImportDeclaration[source.value=/^rxjs\\/internal(\\/|$)/]',
        message: 'Do not import from rxjs/internal. Use the public rxjs API.',
    },
    {
        selector: 'ImportDeclaration[source.value="rxjs/operators"]',
        message: 'Import RxJS operators from rxjs instead of rxjs/operators.',
    },
    {
        selector: 'ImportDeclaration[source.value=/^@angular\\/.*\\/src(\\/|$)/]',
        message: 'Do not import Angular internals. Use public Angular APIs.',
    },
    {
        selector: 'TSAsExpression[typeAnnotation.type="TSAnyKeyword"]',
        message: 'Do not cast to any. Fix the type or narrow the value instead.',
    },
    {
        selector: 'TSTypeAssertion[typeAnnotation.type="TSAnyKeyword"]',
        message: 'Do not cast to any. Fix the type or narrow the value instead.',
    },
];

const noQueueMicrotaskSyntax = [
    {
        selector: 'CallExpression[callee.name="queueMicrotask"]',
        message:
            'Do not use queueMicrotask in Angular code. Use afterNextRender() for post-render DOM work, or model async state explicitly.',
    },
    {
        selector: 'CallExpression[callee.type="MemberExpression"][callee.property.name="queueMicrotask"]',
        message:
            'Do not use queueMicrotask in Angular code. Use afterNextRender() for post-render DOM work, or model async state explicitly.',
    },
];

const noPromiseResolveSyntax = [
    {
        selector: 'CallExpression[callee.type="MemberExpression"][callee.object.name="Promise"][callee.property.name="resolve"]',
        message:
            'Do not use Promise.resolve() in runtime code. Return the real async operation, use afterNextRender() for post-render work, or keep test-only flushing in specs.',
    },
];

const noRedundantBooleanComparisonSyntax = [
    {
        selector:
            'BinaryExpression[operator="==="][left.type="CallExpression"][left.callee.object.name="Number"][left.callee.property.name="isNaN"][right.value=false]',
        message: 'Use !Number.isNaN(value) instead of comparing Number.isNaN(value) with false.',
    },
    {
        selector:
            'BinaryExpression[operator="==="][left.value=false][right.type="CallExpression"][right.callee.object.name="Number"][right.callee.property.name="isNaN"]',
        message: 'Use !Number.isNaN(value) instead of comparing Number.isNaN(value) with false.',
    },
];

// Both layers need these selectors because flat config replaces the full options array.
export const restrictedSyntax = [
    ...noAnyCastSyntax,
    ...noQueueMicrotaskSyntax,
    ...noPromiseResolveSyntax,
    ...noRedundantBooleanComparisonSyntax,
];
