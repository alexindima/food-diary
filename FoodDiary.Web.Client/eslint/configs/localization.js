import { adminTemplates, clientTemplates } from '../scopes.js';

export const translatedStateRules = { 'local/no-static-translated-options': 'error', 'local/no-translated-signal-snapshot': 'error' };

export const localizedTemplateConfigs = [
    {
        files: [clientTemplates, 'projects/*/src/**/*.html'],
        ignores: ['**/*.stories.html'],
        rules: { 'local/no-untranslated-label': 'error' },
    },
    {
        files: [clientTemplates, adminTemplates],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: 'BindingPipe[name=/^(number|percent)$/][args.length<2]',
                    message: 'Pass the current language after digitsInfo so the number or percentage updates when the language changes.',
                },
                {
                    selector: 'BindingPipe[name="currency"][args.length<4]',
                    message: 'Pass the current language after currencyCode, display and digitsInfo.',
                },
                {
                    // Restrict precision arguments on values in rendered text. Signal reads have no arguments.
                    selector:
                        'BoundText :matches(Call, SafeCall)[receiver.name=/^(toFixed|toPrecision|toExponential)$/][args.length>0][receiver.receiver.type!="ImplicitReceiver"][receiver.receiver.type!="ThisReceiver"]',
                    message: 'Format numbers with a pipe and the current language so displayed values follow the selected locale.',
                },
            ],
        },
    },
    {
        files: [clientTemplates],
        rules: { 'local/require-date-display-pipe': ['error', 'diary'] },
    },
    {
        files: [adminTemplates],
        rules: { 'local/require-date-display-pipe': ['error', 'admin'] },
    },
];
