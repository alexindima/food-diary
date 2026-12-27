import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { finalize, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../../../src/testing/dom-testing';
import { requiredItem } from '../../../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../../../src/testing/translate-testing.module';
import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminLessonsFacade } from '../lib/admin-lessons.facade';
import type { AdminLesson } from '../models/admin-lesson.data';
import { AdminLessonEditDialogComponent } from './admin-lesson-edit-dialog';

const LESSON: AdminLesson = {
    id: adminId<'lesson'>('audit-lesson'),
    title: 'Audit lesson draft',
    content: '<p>Retained lesson content</p>',
    summary: null,
    locale: 'en',
    category: 'NutritionBasics',
    difficulty: 'Beginner',
    estimatedReadMinutes: 3,
    sortOrder: 0,
    isPublished: false,
    createdOnUtc: adminUtcInstant('2026-10-17T00:00:00Z'),
    modifiedOnUtc: null,
};

async function chooseOptionAsync(fixture: ComponentFixture<AdminLessonEditDialogComponent>, index: number, label: string): Promise<void> {
    stubScrollIntoView();
    const host = fixture.nativeElement as HTMLElement;
    requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-select button'), index).click();
    fixture.detectChanges();
    await fixture.whenStable();
    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
        candidate => candidate.textContent.trim() === label,
    );
    if (option === undefined) {
        throw new Error(`Missing lesson option ${label}`);
    }
    option.click();
    fixture.detectChanges();
}

it('keeps a stored custom icon available even if it is not a built-in token', () => {
    TestBed.configureTestingModule({
        imports: [AdminLessonEditDialogComponent],
        providers: [
            provideAdminTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: { ...LESSON, categoryIcon: 'legacy-icon' } },
            { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            { provide: AdminLessonsFacade, useValue: {} },
        ],
    });
    const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
    expect(fixture.componentInstance['iconOptions']()).toContainEqual({ value: 'legacy-icon', label: 'legacy-icon' });
});

describe('Admin lesson category editing', () => {
    it('selects a category by locale, with translated built-ins and no metadata leaking to another language', async () => {
        const update = vi.fn().mockReturnValue(new Subject<AdminLesson>());
        TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideAdminTranslateTesting(),
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        ...LESSON,
                        categories: [
                            { category: 'Outdoor', locale: 'en', categoryLabel: 'Outdoors', categoryIcon: 'eco', categoryColor: 'green' },
                            { category: 'Outdoor', locale: 'ru', categoryLabel: 'На природе', categoryIcon: 'eco', categoryColor: 'teal' },
                        ],
                    },
                },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
                { provide: AdminLessonsFacade, useValue: { update } },
            ],
        });
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        fixture.detectChanges();
        const component = fixture.componentInstance;
        expect(component['categoryOptions']()).toContainEqual({ value: 'NutritionBasics', label: 'Nutrition Basics' });
        expect(component['categoryOptions']()).toContainEqual({ value: 'Outdoor', label: 'Outdoors' });
        await chooseOptionAsync(fixture, 1, 'Outdoors');
        expect(component['formModel']()).toMatchObject({ categoryLabel: 'Outdoors', categoryColor: 'green' });
        await chooseOptionAsync(fixture, 0, 'ru');
        component['onSave']();
        expect(update).toHaveBeenCalledExactlyOnceWith(
            LESSON.id,
            expect.objectContaining({
                category: 'Outdoor',
                locale: 'ru',
                categoryLabel: 'На природе',
                categoryIcon: 'eco',
                categoryColor: 'teal',
            }),
        );
    });

    it('requires a valid new category code and sends its label, icon and color', async () => {
        const create = vi.fn().mockReturnValue(new Subject<AdminLesson>());
        TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideAdminTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: { ...LESSON, isNew: true } },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
                { provide: AdminLessonsFacade, useValue: { create } },
            ],
        });
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        const component = fixture.componentInstance;
        fixture.detectChanges();
        await chooseOptionAsync(fixture, 1, 'New category…');
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('Category code');
        component['form'].categoryCode().value.set('#bad');
        component['onSave']();
        expect(create).not.toHaveBeenCalled();
        component['formModel'].update(model => ({
            ...model,
            categoryCode: ' Outdoor.1 ',
            categoryLabel: 'Outdoors',
            categoryColor: 'teal',
            categoryIcon: 'eco',
        }));
        component['onSave']();
        expect(create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                category: 'Outdoor.1',
                categoryLabel: 'Outdoors',
                categoryIcon: 'eco',
                categoryColor: 'teal',
            }),
        );
    });
});

describe('AdminLessonEditDialogComponent pending save', () => {
    it.each([true, false])('prevents cancellation while saving and unlocks after failure (new=%s)', async isNew => {
        const pending = new Subject<AdminLesson>();
        const operation = vi.fn().mockReturnValue(pending.asObservable());
        const dialogRef = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: { ...LESSON, isNew } },
                { provide: FdUiDialogRef, useValue: dialogRef },
                { provide: AdminLessonsFacade, useValue: { create: operation, update: operation } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        fixture.componentInstance['onSave']();
        fixture.detectChanges();
        const cancel = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
            '.dialog-actions fd-ui-button:first-child button',
        );
        expect(cancel?.disabled).toBe(true);
        const title = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="text"]');
        expect(title?.disabled).toBe(true);
        expect(fixture.componentInstance['form'].title().disabled()).toBe(true);
        fixture.componentInstance['onCancel']();
        expect(dialogRef.close).not.toHaveBeenCalled();
        pending.error(new Error('offline'));
        fixture.detectChanges();
        expect(cancel?.disabled).toBe(false);
        expect(title?.disabled).toBe(false);
        expect(title?.value).toBe(LESSON.title);
        fixture.componentInstance['onCancel']();
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(false);
    });

    it('ends a pending save subscription when its dialog is destroyed', async () => {
        const pending = new Subject<AdminLesson>();
        const finished = vi.fn();
        const operation = vi.fn().mockReturnValue(pending.pipe(finalize(finished)));
        const dialogRef = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: LESSON },
                { provide: FdUiDialogRef, useValue: dialogRef },
                { provide: AdminLessonsFacade, useValue: { create: operation, update: operation } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        fixture.componentInstance['onSave']();
        fixture.destroy();
        expect(finished).toHaveBeenCalledOnce();
        pending.next(LESSON);
        expect(dialogRef.close).not.toHaveBeenCalled();
    });
});

describe('AdminLessonEditDialogComponent numeric validation', () => {
    it.each([
        { field: 'estimatedReadMinutes', value: 0 },
        { field: 'estimatedReadMinutes', value: 1.5 },
        { field: 'estimatedReadMinutes', value: 2147483648 },
        { field: 'sortOrder', value: -1 },
        { field: 'sortOrder', value: 1.5 },
        { field: 'sortOrder', value: 2147483648 },
    ] as const)('rejects $field=$value before sending a request and allows a corrected value', async ({ field, value }) => {
        const operation = vi.fn().mockReturnValue(new Subject<AdminLesson>());
        await TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: LESSON },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
                { provide: AdminLessonsFacade, useValue: { create: operation, update: operation } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        const component = fixture.componentInstance;
        component['formModel'].update(model => ({ ...model, [field]: value }));
        fixture.detectChanges();
        component['onSave']();
        expect(operation).not.toHaveBeenCalled();
        expect(component['form']().invalid()).toBe(true);

        component['formModel'].update(model => ({ ...model, [field]: 2147483647 }));
        component['onSave']();
        expect(operation).toHaveBeenCalledExactlyOnceWith(LESSON.id, expect.objectContaining({ [field]: 2147483647 }));
    });
});

describe('AdminLessonEditDialogComponent save recovery', () => {
    it.each([true, false])('announces a failed save and retains the draft before retry (new=%s)', async isNew => {
        const operation = vi.fn().mockReturnValueOnce(throwError(() => new Error('unavailable')));
        const dialogRef = { close: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: { ...LESSON, isNew } },
                { provide: FdUiDialogRef, useValue: dialogRef },
                { provide: AdminLessonsFacade, useValue: { create: operation, update: operation } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        fixture.detectChanges();
        fixture.componentInstance['onSave']();
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('ADMIN_LESSONS.SAVE_ERROR');
        expect(host.querySelector<HTMLInputElement>('fd-ui-input input')?.value).toBe(LESSON.title);
        expect(requiredItem(host.querySelectorAll<HTMLTextAreaElement>('textarea'), 1).value).toBe(LESSON.content);
        expect(dialogRef.close).not.toHaveBeenCalled();

        const pending = new Subject<AdminLesson>();
        operation.mockReturnValueOnce(pending.asObservable());
        fixture.componentInstance['onSave']();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect([...host.querySelectorAll<HTMLButtonElement>('.dialog-actions button')].at(-1)?.disabled).toBe(true);

        pending.next(LESSON);
        pending.complete();
        fixture.detectChanges();
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(true);
        expect(operation).toHaveBeenCalledTimes(2);
    });
});

describe('Admin lesson edit and preview', () => {
    it('previews an older lesson and saves the edited summary with its published default', async () => {
        const close = vi.fn();
        TestBed.configureTestingModule({
            imports: [AdminLessonEditDialogComponent],
            providers: [
                provideTranslateTesting(),
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: { ...LESSON, locale: '', category: '', difficulty: '', estimatedReadMinutes: 0, isPublished: undefined },
                },
                { provide: FdUiDialogRef, useValue: { close } },
            ],
        });
        const fixture = TestBed.createComponent(AdminLessonEditDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const preview = host.querySelector<HTMLButtonElement>('.preview-toggle button');
        preview?.click();
        fixture.detectChanges();
        expect(host.querySelector('.preview p')?.textContent).toBe('Retained lesson content');
        preview?.click();
        fixture.detectChanges();
        expect(host.querySelector('.preview')).toBeNull();
        expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);

        const summary = host.querySelector('textarea');
        if (summary === null) {
            throw new Error('Expected the summary field.');
        }
        summary.value = 'Updated summary';
        summary.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        const save = [...host.querySelectorAll<HTMLButtonElement>('.dialog-actions button')].at(-1);
        save?.click();

        const http = TestBed.inject(HttpTestingController);
        const request = http.expectOne(candidate => candidate.method === 'PUT' && candidate.url.endsWith(`/admin/lessons/${LESSON.id}`));
        expect(request.request.body).toMatchObject({
            summary: 'Updated summary',
            content: LESSON.content,
            locale: 'ru',
            category: 'NutritionBasics',
            difficulty: 'Beginner',
            estimatedReadMinutes: 5,
            isPublished: true,
        });
        request.flush({ ...LESSON, summary: 'Updated summary' });
        await fixture.whenStable();
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
        http.verify();
    });
});
