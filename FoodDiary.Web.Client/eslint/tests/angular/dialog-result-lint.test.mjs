import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import noUnownedDialogResult from '../../rules/angular/no-unowned-dialog-result.js';

const rule = 'local/no-unowned-dialog-result';

function diagnostics(source) {
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { local: { rules: { 'no-unowned-dialog-result': noUnownedDialogResult } } },
        rules: { [rule]: 'error' },
    };
    return new Linter().verify(source, [config], { filename: 'page.ts' });
}

function lint(source) {
    return diagnostics(source).map(message => message.messageId);
}

test('reports direct result callbacks on component methods, including observer objects', () => {
    assert.deepEqual(
        lint(`
        import { Component as Page } from '@angular/core';
        @Page({}) class List {
            open() {
                this.dialogs.open(Detail).afterClosed().subscribe(result => this.edit(result));
                ref.afterClosed().subscribe(() => this.reload());
                ref.afterClosed().subscribe({ next: result => this.apply(result) });
            }
        }
    `),
        ['unowned', 'unowned', 'unowned'],
    );
});

test('allows owned subscriptions and completion-only cleanup', () => {
    assert.deepEqual(
        lint(`
        import { Component } from '@angular/core';
        @Component({}) class Page {
            open() {
                ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());
                this.afterOwnedDialogClosed(ref).subscribe(result => this.apply(result));
                this.subscriptions.add(ref.afterClosed().subscribe(() => this.reload()));
                ref.afterClosed().subscribe({ complete: unregister });
                ref.closed.subscribe(() => this.cleanup());
            }
        }
    `),
        [],
    );
});

test('does not infer ownership of class fields, services or nested classes from a component', () => {
    assert.deepEqual(
        lint(`
        import { Component, Service } from '@angular/core';
        @Component({}) class Page {
            subscription = ref.afterClosed().subscribe(() => this.reload());
            register() {
                class Helper { listen() { ref.afterClosed().subscribe(() => work()); } }
            }
        }
        @Service() class Dialogs { open() { ref.afterClosed().subscribe(() => navigate()); } }
    `),
        [],
    );
});

test('requires owner cleanup for direct firstValueFrom results in components and local facades', () => {
    const messages = diagnostics(`
        import { Component, Injectable as Scoped } from '@angular/core';
        import { firstValueFrom as first } from 'rxjs';
        import * as rx from 'rxjs';
        @Component({}) class Editor {
            async leave() {
                await first(this.dialogs.open(Confirm).afterClosed());
            }
        }
        @Scoped() class EditorFacade {
            confirm() {
                return rx.firstValueFrom(this.dialogs.open(Confirm).afterClosed(), { defaultValue: false });
            }
        }
    `);
    assert.deepEqual(
        messages.map(({ messageId, line }) => [messageId, line]),
        [
            ['unownedPromise', 7],
            ['unownedPromise', 12],
        ],
    );
});

test('respects owned or retained dialogs, shadowed names and singleton services', () => {
    assert.deepEqual(
        lint(`
        import { Component, Injectable, Service } from '@angular/core';
        import { firstValueFrom } from 'rxjs';
        @Component({}) class Editor {
            open() {
                const ref = this.dialogs.open(Confirm);
                this.owner.onDestroy(() => ref.close());
                firstValueFrom(ref.afterClosed());
                firstValueFrom(afterOwnedDialogClosed(ref, this.owner));
                firstValueFrom(this.dialogs.open(Confirm).afterClosed().pipe(takeUntilDestroyed(this.owner)));
            }
            other(firstValueFrom) { firstValueFrom(this.dialogs.open(Confirm).afterClosed()); }
        }
        @Injectable({ providedIn: 'root' }) class AppFacade {
            confirm() { return firstValueFrom(this.dialogs.open(Confirm).afterClosed()); }
        }
        @Service() class Dialogs {
            confirm() { return firstValueFrom(this.dialogs.open(Confirm).afterClosed()); }
        }
    `),
        [],
    );
});

test('the dialog result rule runs on runtime client and admin sources only', async () => {
    const eslint = new ESLint();
    for (const file of ['src/app/page.ts', 'projects/fooddiary-admin/src/app/page.ts']) {
        const config = await eslint.calculateConfigForFile(file);
        assert.equal(config.rules[rule]?.[0], 2, file);
    }
    assert.equal((await eslint.calculateConfigForFile('src/app/page.spec.ts')).rules[rule], undefined);
});
