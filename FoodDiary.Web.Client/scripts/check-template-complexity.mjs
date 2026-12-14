import templatePlugin from '@angular-eslint/eslint-plugin-template';
import templateParser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

const rule = '@angular-eslint/template/cyclomatic-complexity';
const config = await new ESLint().calculateConfigForFile('src/app/template-lint-guardrail.html');
const [severity, { maxComplexity }] = config.rules[rule];
if (severity !== 2 || maxComplexity !== 5) throw new Error('Every template must enforce a complexity limit of five.');

const linter = new Linter();
const check = [
    {
        files: ['**/*.html'],
        languageOptions: { parser: templateParser },
        plugins: { '@angular-eslint/template': templatePlugin },
        rules: { [rule]: ['error', { maxComplexity }] },
    },
];

// Check the rule and parser together. Angular reports once per branch above the limit.
function excess(source, filename) {
    const messages = linter.verify(source, check, { filename, allowInlineConfig: false });
    for (const message of messages) {
        if (message.ruleId !== rule || message.messageId !== 'cyclomaticComplexity') {
            throw new Error(`${filename} (${message.line}) ${message.message}`);
        }
    }
    return messages.length;
}

if (excess('@if (visible) { <p>Test</p> }\n'.repeat(maxComplexity + 2), 'probe.html') !== 2) {
    throw new Error('Unexpected Angular complexity diagnostics. Check the rule and template parser before updating limits.');
}
