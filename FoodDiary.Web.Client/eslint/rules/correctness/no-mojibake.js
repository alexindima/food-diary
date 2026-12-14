/* eslint-disable @typescript-eslint/explicit-function-return-type -- local rule helpers are inferred from ESLint AST shapes */
const mojibakeMarkers = [
    { codePoint: 0xfffd, label: 'replacement character' },
    { codePoint: 0x00c2, label: 'U+00C2' },
    { codePoint: 0x00c3, label: 'U+00C3' },
    { codePoint: 0x00d0, label: 'U+00D0' },
    { codePoint: 0x00d1, label: 'U+00D1' },
    { codePoint: 0x00f0, label: 'U+00F0' },
].map(marker => ({
    ...marker,
    value: String.fromCodePoint(marker.codePoint),
}));

const createNoMojibakeRule = context => ({
    Program() {
        const source = context.sourceCode.getText();

        for (const marker of mojibakeMarkers) {
            const index = source.indexOf(marker.value);
            if (index === -1) {
                continue;
            }

            context.report({
                loc: context.sourceCode.getLocFromIndex(index),
                messageId: 'mojibake',
                data: {
                    marker: marker.label,
                },
            });
        }
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow common mojibake and replacement-character artifacts in source files.',
        },
        messages: {
            mojibake: 'Possible mojibake or encoding artifact: `{{marker}}`.',
        },
        schema: [],
    },
    create: createNoMojibakeRule,
};
