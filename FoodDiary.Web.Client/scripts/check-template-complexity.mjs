import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import templatePlugin from '@angular-eslint/eslint-plugin-template';
import templateParser from '@angular-eslint/template-parser';
import { ESLint, Linter } from 'eslint';

const rule = '@angular-eslint/template/cyclomatic-complexity';
const file = 'eslint.template-complexity-baseline.json';
const baseline = JSON.parse(readFileSync(file, 'utf8'));
const config = await new ESLint().calculateConfigForFile('src/app/template-lint-guardrail.html');
const [severity, { maxComplexity }] = config.rules[rule];
if (severity !== 2) throw new Error('Template complexity must be enabled as an error.');

const linter = new Linter();
const check = [
    {
        files: ['**/*.html'],
        languageOptions: { parser: templateParser },
        plugins: { '@angular-eslint/template': templatePlugin },
        rules: { [rule]: ['error', { maxComplexity }] },
    },
];

// Angular reports once per branch over the limit. Check the installed parser and
// rule together before using that count to tighten any existing exception.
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

let stale = false;
for (const [path, limit] of Object.entries(baseline)) {
    if (!Number.isInteger(limit) || limit <= maxComplexity || !path.endsWith('.html') || /[*?{}[\]!]/u.test(path)) {
        throw new Error(`Invalid template complexity exception for ${path}`);
    }
    const branches = existsSync(path) ? excess(readFileSync(path, 'utf8'), path) : 0;
    const actual = maxComplexity + branches;
    if (actual > limit) throw new Error(`${path} exceeds the template limit of ${limit}. Simplify the template.`);
    if (actual === limit) continue;

    stale = true;
    if (branches === 0) delete baseline[path];
    else baseline[path] = actual;
    console.log(`${path} can use ${branches === 0 ? 'the default limit' : actual} (was ${limit})`);
}

if (stale) {
    if (!process.argv.includes('--write')) throw new Error('Run npm run lint:templates:tighten to remove or lower stale limits.');
    writeFileSync(file, JSON.stringify(baseline, null, 4) + '\n');
}
