import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';

import noFdUiKitSelfImport from '../../rules/architecture/no-fd-ui-kit-self-import.js';
import noHttpClientInPresentation from '../../rules/architecture/no-http-client-in-presentation.js';
import noLegacyTypeBucketFile from '../../rules/architecture/no-legacy-type-bucket-file.js';
import noNewApiImportInPresentation from '../../rules/architecture/no-new-api-import-in-presentation.js';

const tester = new RuleTester({ languageOptions: { parser } });

test('recognizes aliased HttpClient imports only in runtime presentation files', () => {
    const code = "import { HttpClient as Client } from '@angular/common/http';";
    tester.run('no-http-client-in-presentation', noHttpClientInPresentation, {
        valid: [
            { code, filename: 'src/app/features/meals/api/meals.service.ts' },
            { code, filename: 'src/app/features/meals/pages/meals.spec.ts' },
            { code, filename: 'src/app/components/shared/search.stories.ts' },
        ],
        invalid: [
            {
                code,
                filename: 'projects/fooddiary-admin/src/app/features/users/pages/users.ts',
                errors: [{ messageId: 'httpClientInPresentation' }],
            },
        ],
    });
});

test('preserves the type-only exception for direct API imports', () => {
    const filename = 'src/app/features/meals/dialogs/add-meal.ts';
    tester.run('no-new-api-import-in-presentation', noNewApiImportInPresentation, {
        valid: [
            { filename, code: "import type { Request } from '../api/meals';" },
            { filename, code: "import { Facade } from '../lib/meals.facade';" },
        ],
        invalid: [{ filename, code: "import { Meals } from '../api/meals';", errors: [{ messageId: 'apiImportInPresentation' }] }],
    });
});

test('distinguishes existing legacy services from new top-level services', () => {
    const code = 'export class Service {}';
    tester.run('no-legacy-type-bucket-file', noLegacyTypeBucketFile, {
        valid: [
            { code, filename: 'src/app/services/navigation.service.spec.ts' },
            { code, filename: 'src/app/features/items/lib/items.service.ts' },
        ],
        invalid: [{ code, filename: 'src/app/services/items.service.ts', errors: [{ messageId: 'legacyTypeBucket' }] }],
    });
});

test('recognizes fd-ui-kit and its subpaths without matching similarly named packages', () => {
    tester.run('no-fd-ui-kit-self-import', noFdUiKitSelfImport, {
        valid: ["import { Button } from './button';", "import 'fd-ui-kit-examples';"],
        invalid: [
            { code: "import 'fd-ui-kit';", errors: [{ messageId: 'selfImport' }] },
            { code: "import 'fd-ui-kit/button';", errors: [{ messageId: 'selfImport' }] },
        ],
    });
});
