import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const frontend = resolve(import.meta.dirname, '..');
const app = 'src/app/features/';
const admin = 'projects/fooddiary-admin/src/app/features/';
const recipe = app + 'recipes/lib/recipe-manage.facade.ts';
const report = app + 'explore/dialogs/report-dialog/report-dialog.ts';

// Each fault must break a specific passing test. Keep these edits local and unambiguous.
const faults = {
    autosave: {
        file: 'src/app/shared/lib/autosave-queue.ts',
        before: 'Subject, switchMap, takeUntil',
        after: 'Subject, exhaustMap as switchMap, takeUntil',
        test: 'restarts the debounce interval after each edit',
    },
    nutrients: {
        file: app + 'dashboard/lib/dashboard-nutrition.utils.ts',
        before: 'current: s.statistics.averageFats,',
        after: 'current: s.statistics.averageCarbs,',
        test: 'should return 4 nutrient bars from snapshot',
    },
    locale: {
        file: app + 'dietologist/pages/clients/dietologist-clients-lib/dietologist-clients.mapper.ts',
        before: 'formatDietologistDate(client.acceptedAtUtc, language)',
        after: "formatDietologistDate(client.acceptedAtUtc, 'ru')",
        test: 'formats the connection date for en on the client card',
    },
    alcohol: {
        file: recipe,
        before: 'alcohol += summary.alcohol;',
        after: 'alcohol = summary.alcohol;',
        test: 'adds product and nested recipe nutrients across steps',
    },
    'recipe-submit': {
        file: recipe,
        before: 'this.isSubmitting.set(true);\n        this.recipeService\n            .create(',
        after: 'this.isSubmitting.set(false);\n        this.recipeService\n            .create(',
        test: 'blocks a duplicate create',
    },
    'report-submit': {
        file: report,
        before: 'this.isSubmitting.set(true);',
        after: 'this.isSubmitting.set(false);',
        test: 'blocks duplicate reports',
    },
    'report-cleanup': {
        file: report,
        before: 'takeUntilDestroyed(this.destroyRef)',
        after: 'takeUntilDestroyed({ destroyed: this.destroyRef.destroyed, onDestroy: () => () => {} })',
        test: 'stops listening for a pending report',
    },
    roles: {
        file: admin + 'admin-users/dialogs/admin-user-edit-dialog.html',
        before: '[checked]="formModel().roles.includes(role)"',
        after: '[checked]="false"',
        test: 'shows the assigned roles and saves a replacement',
    },
    impersonation: {
        file: admin + 'admin-users/dialogs/admin-user-impersonation-dialog.html',
        before: '[disabled]="isSubmitting()">',
        after: '[disabled]="true">',
        test: 'starts impersonation from the submit button',
    },
    consent: {
        file: admin + 'admin-auth/lib/admin-auth.interceptor.ts',
        before: 'return throwError(() => error);\n        }),',
        after: "return throwError(() => adminApiErrorCode(error) === 'Ai.ConsentRequired' ? new Error('Forbidden') : error);\n        }),",
        test: 'forwards AI consent failures to the feature',
    },
    upload: {
        file: admin + 'admin-ai-prompts/components/admin-ai-prompt-workbench.ts',
        before: '} finally {\n            this.uploading.set(false);\n        }',
        after: '}\n        this.uploading.set(false);',
        test: 'drops a photo uploaded before leaving and reopening the same locale',
    },
};

export function mutate(source, { before, after }) {
    const parts = source.replaceAll('\r\n', '\n').split(before);
    if (parts.length !== 2 || before === after) throw new Error('Expected exactly one mutation target. Review the source and fault.');
    return parts.join(after);
}

export function verifyResult(result, exitCode, test, mutated) {
    const matches = result.testResults.flatMap(suite => suite.assertionResults).filter(item => item.title.includes(test));
    if (matches.length !== 1) throw new Error('Expected one test matching "' + test + '"');
    const [match] = matches;
    if (!mutated) {
        if (exitCode !== 0 || !result.success || match.status !== 'passed') throw new Error('Baseline failed: ' + match.fullName);
        return;
    }
    if (exitCode === 0 || match.status === 'passed') throw new Error('Fault survived: ' + match.fullName);
    // Vitest wraps failed promise matchers (e.g. rejects.toBeInstanceOf) in a plain Error.
    const message = match.failureMessages[0]?.trimStart() ?? '';
    const assertion = message.startsWith('AssertionError:') || /^Error: expected .+\r?\n\s+at Assertion\./u.test(message);
    if (
        exitCode !== 1 ||
        result.success ||
        result.numFailedTests !== 1 ||
        match.status !== 'failed' ||
        match.failureMessages.length !== 1 ||
        !assertion
    ) {
        throw new Error('Inconclusive run: ' + JSON.stringify(match));
    }
}

function runTests(cwd, project, cases, faultName) {
    const specs = new Set(cases.map(item => item.file.replace(/\.(ts|html)$/u, '.spec.ts')));
    const output = join(cwd, (faultName ?? 'baseline-' + project) + '.json');
    const cli = join(frontend, 'node_modules/@angular/cli/bin/ng.js');
    const args = [
        cli,
        'test',
        project,
        '--watch=false',
        '--reporters=json',
        '--output-file=' + output,
        ...Array.from(specs, file => '--include=' + file),
    ];
    const run = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', windowsHide: true });
    if (run.error) throw run.error;
    if (!existsSync(output)) throw new Error('No Vitest report for ' + (faultName ?? project) + '. Check the Angular build output.');
    const result = JSON.parse(readFileSync(output, 'utf8'));
    for (const item of cases) verifyResult(result, run.status, item.test, faultName !== undefined);
}

function run(names) {
    const selected = names.length ? [...new Set(names)] : Object.keys(faults);
    for (const name of selected) {
        if (!Object.hasOwn(faults, name)) throw new Error('Choose from: ' + Object.keys(faults).join(', '));
    }
    const cache = join(frontend, '.angular');
    mkdirSync(cache, { recursive: true });
    const cwd = mkdtempSync(join(cache, 'mutation-'));
    try {
        // The project inherits node_modules from the parent workspace. Never write into the checkout's sources.
        for (const path of [
            'src',
            'projects',
            'assets',
            // angular.json references the font stylesheet by workspace-relative path.
            'node_modules/@material-design-icons/font',
            'angular.json',
            'package.json',
            'tsconfig.json',
            'tsconfig.app.json',
            'tsconfig.spec.json',
            'vitest.config.mjs',
            'vitest.angular.config.mjs',
            'scripts/angular-metadata-coverage.mjs',
        ]) {
            cpSync(join(frontend, path), join(cwd, path), { recursive: true, filter: entry => !lstatSync(entry).isSymbolicLink() });
        }
        for (const project of ['food-diary-web-client', 'fooddiary-admin']) {
            const group = selected.filter(name => faults[name].file.startsWith(admin) === (project === 'fooddiary-admin'));
            if (!group.length) continue;
            runTests(
                cwd,
                project,
                group.map(name => faults[name]),
            );
            for (const name of group) {
                const fault = faults[name];
                const path = join(cwd, fault.file);
                const original = readFileSync(path, 'utf8');
                console.log('Checking ' + name);
                writeFileSync(path, mutate(original, fault));
                runTests(cwd, project, [fault], name);
                writeFileSync(path, original);
                console.log('Detected ' + name);
            }
        }
        console.log('Detected all ' + selected.length + ' selected faults.');
    } finally {
        rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
    }
}

if (import.meta.main) run(process.argv.slice(2));
