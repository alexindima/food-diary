/* eslint-disable @typescript-eslint/explicit-function-return-type -- The JavaScript rule receives Angular template parser nodes. */
const labels = new Set(['aria-label', 'ariaLabel', 'aria-description', 'aria-valuetext', 'alt', 'placeholder', 'title']);
const brandNames = new Set(['Food Diary', 'Open Food Facts']);

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            untranslated:
                'Translate the value of {{attribute}} or pass localized text from the consumer. Use an empty alt for decorative images.',
        },
    },
    create(context) {
        function check(attribute, value) {
            if (typeof value !== 'string' || !labels.has(attribute.name) || !/\p{L}/u.test(value) || brandNames.has(value.trim())) {
                return;
            }
            const loc = context.sourceCode.parserServices.convertNodeSourceSpanToLoc(attribute.sourceSpan);
            context.report({ loc, messageId: 'untranslated', data: { attribute: attribute.name } });
        }
        return {
            TextAttribute(attribute) {
                check(attribute, attribute.value);
            },
            BoundAttribute(attribute) {
                if (attribute.value.ast.type === 'LiteralPrimitive') {
                    check(attribute, attribute.value.ast.value);
                }
            },
        };
    },
};
