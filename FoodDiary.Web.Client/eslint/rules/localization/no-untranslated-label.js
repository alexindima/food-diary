const labels = new Set(['aria-label', 'ariaLabel', 'aria-description', 'aria-valuetext', 'alt', 'placeholder', 'title', 'disabledReason']);
const invariantText = new Set(['Food Diary', 'Open Food Facts', 'HH:mm', 'UTC']);

function needsTranslation(value) {
    return typeof value === 'string' && /\p{L}/u.test(value.replaceAll('Δ', '')) && !invariantText.has(value.trim());
}

function hasLiteralText(node) {
    const strings = node.type === 'Interpolation' ? node.strings : node.elements.map(part => part.text);
    return strings.some(needsTranslation) || node.expressions.some(hasLiteral);
}

// Follow displayed values only. Conditions, pipe arguments and calls may contain keys or format strings.
function hasLiteral(node) {
    switch (node.type) {
        case 'LiteralPrimitive': {
            return needsTranslation(node.value);
        }
        case 'Conditional': {
            return hasLiteral(node.trueExp) || hasLiteral(node.falseExp);
        }
        case 'ParenthesizedExpression': {
            return hasLiteral(node.expression);
        }
        case 'Binary': {
            return ['||', '??'].includes(node.operation) && (hasLiteral(node.left) || hasLiteral(node.right));
        }
        case 'Interpolation':
        case 'TemplateLiteral': {
            return hasLiteralText(node);
        }
        default: {
            return false;
        }
    }
}

export default {
    meta: {
        type: 'problem',
        schema: [],
        messages: {
            untranslated:
                'Translate the value of {{attribute}} or pass localized text from the consumer. Use an empty alt for decorative images.',
            untranslatedText: 'Translate the text surrounding the displayed value or pass localized text from the consumer.',
        },
    },
    create(context) {
        function reportLabel(attribute) {
            const loc = context.sourceCode.parserServices.convertNodeSourceSpanToLoc(attribute.sourceSpan);
            context.report({ loc, messageId: 'untranslated', data: { attribute: attribute.name } });
        }
        return {
            TextAttribute(attribute) {
                if (labels.has(attribute.name) && needsTranslation(attribute.value)) {
                    reportLabel(attribute);
                }
            },
            BoundAttribute(attribute) {
                if (labels.has(attribute.name) && hasLiteral(attribute.value.ast)) {
                    reportLabel(attribute);
                }
            },
            BoundText(node) {
                if (hasLiteral(node.value.ast)) {
                    context.report({ node, messageId: 'untranslatedText' });
                }
            },
        };
    },
};
