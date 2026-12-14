import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, describe, expect, it, vi } from 'vitest';

import enCore from '../../../../../assets/i18n/en/core.json';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FD_UI_DIALOG_DATA } from '../dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from '../dialog/fd-ui-dialog-ref';
import { FdUiTableColumnsDialogComponent } from './fd-ui-table-columns-dialog';

const defaults = [
    { id: 'label', visible: true },
    { id: 'category', visible: true },
    { id: 'date', visible: true },
] as const;
const columnData = {
    title: 'Columns',
    columns: defaults,
    defaults,
    definitions: {
        label: { label: 'Label', required: true },
        category: { label: 'Category' },
        date: { label: 'Date' },
    },
};

function openColumnsDialog(): {
    fixture: ComponentFixture<FdUiTableColumnsDialogComponent>;
    close: ReturnType<typeof vi.fn>;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: columnData },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enCore);
    translate.use('en');
    const fixture = TestBed.createComponent(FdUiTableColumnsDialogComponent);
    fixture.detectChanges();
    return { fixture, close };
}

function byButton(fixture: ComponentFixture<FdUiTableColumnsDialogComponent>, name: string): HTMLButtonElement {
    const root = fixture.nativeElement as HTMLElement;
    const match = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        button => (button.getAttribute('aria-label') ?? button.textContent.trim()) === name,
    );
    if (match === undefined) {
        throw new Error(`Missing dialog button: ${name}`);
    }
    return match;
}

describe('Table columns dialog', () => {
    it('keeps the order when a click reaches a disabled move control at either edge', () => {
        const { fixture, close } = openColumnsDialog();
        for (const name of ['Move Label up', 'Move Date down']) {
            const button = byButton(fixture, name);
            expect(button.disabled).toBe(true);
            button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            fixture.detectChanges();
        }

        byButton(fixture, 'Save').click();
        expect(close).toHaveBeenCalledExactlyOnceWith(defaults);
    });

    it('moves a column, hides another and returns the edited layout only on save', () => {
        const { fixture, close } = openColumnsDialog();
        const toggles = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        const [label, category] = toggles;
        assert.isDefined(label);
        assert.isDefined(category);
        expect(label.disabled).toBe(true);
        category.click();
        byButton(fixture, 'Move Date up').click();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();

        byButton(fixture, 'Save').click();
        expect(close).toHaveBeenCalledExactlyOnceWith([
            { id: 'label', visible: true },
            { id: 'date', visible: true },
            { id: 'category', visible: false },
        ]);
        expect(defaults.at(-1)?.id).toBe('date');
    });

    it('resets the draft layout and discards it on cancel', () => {
        const { fixture, close } = openColumnsDialog();
        expect(byButton(fixture, 'Move Label up').disabled).toBe(true);
        expect(byButton(fixture, 'Move Date down').disabled).toBe(true);
        byButton(fixture, 'Move Label down').click();
        fixture.detectChanges();
        expect(byButton(fixture, 'Move Label up').disabled).toBe(false);
        byButton(fixture, 'Reset columns').click();
        fixture.detectChanges();
        expect(byButton(fixture, 'Move Label up').disabled).toBe(true);
        byButton(fixture, 'Cancel').click();
        expect(close).toHaveBeenCalledExactlyOnceWith();
    });
});
