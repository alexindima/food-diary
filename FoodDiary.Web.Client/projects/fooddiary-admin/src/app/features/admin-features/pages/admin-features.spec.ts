import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiSelectComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { provideAdminTranslateTesting } from '../../../../testing/admin-translate-testing';
import type { AdminFeature } from '../models/admin-feature';
import { AdminFeaturesComponent } from './admin-features';

const url = environment.apiUrls.auth.replace(/\/auth$/, '/admin/features');
const item: AdminFeature = {
    key: 'example',
    nameEn: 'Test feature',
    nameRu: 'Тестовая функция',
    descriptionEn: 'For testing',
    descriptionRu: 'Для проверки',
    mode: 'Off',
    readyForRemoval: false,
};

function render(): {
    fixture: ComponentFixture<AdminFeaturesComponent>;
    root: HTMLElement;
    http: HttpTestingController;
    list: TestRequest;
} {
    const fixture = TestBed.createComponent(AdminFeaturesComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const list = http.expectOne({ method: 'GET', url });
    return { fixture, root, http, list };
}

beforeEach(() => {
    TestBed.configureTestingModule({
        imports: [AdminFeaturesComponent],
        providers: [provideAdminTranslateTesting(), provideHttpClient(), provideHttpClientTesting()],
    });
});

afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
});

describe('Admin feature registry', () => {
    it('shows an empty registry without offering a write', async () => {
        const { fixture, root, list } = render();
        expect(root.querySelector('.fd-ui-card[aria-busy="true"] [inert] .admin-card-placeholder')).not.toBeNull();
        expect(root.querySelector('fd-ui-empty-state')).toBeNull();
        list.flush([]);
        await fixture.whenStable();
        expect(root.textContent).toContain('No new features yet');
        expect(root.querySelector('form')).toBeNull();
    });

    it.each([{ mode: 'unknown' }, { readyForRemoval: null }])('rejects incomplete or invalid responses %o', async override => {
        const { fixture, root, list } = render();
        list.flush([{ ...item, ...override }]);
        await fixture.whenStable();
        expect(root.querySelector('fd-admin-load-error')).toBeInstanceOf(HTMLElement);
        expect(root.querySelector('form')).toBeNull();
    });

    it('reloads after a failed fetch and ignores form submission for an unchanged audience', async () => {
        const { fixture, root, http, list } = render();
        list.error(new ProgressEvent('offline'));
        await fixture.whenStable();
        const retry = root.querySelector('fd-admin-load-error button');
        assert.instanceOf(retry, HTMLButtonElement);
        retry.click();
        fixture.detectChanges();
        http.expectOne({ method: 'GET', url }).flush([item]);
        await fixture.whenStable();
        expect(root.querySelector('fd-admin-load-error')).toBeNull();
        const form = root.querySelector('form');
        assert.instanceOf(form, HTMLFormElement);
        form.requestSubmit();
        await fixture.whenStable();
        http.expectNone(request => request.method === 'PUT');
        expect(root.textContent).toContain(item.nameEn);
    });

    it('updates labels in place and shows only the server-confirmed audience and removal status', async () => {
        const { fixture, root, http, list } = render();
        const other: AdminFeature = { ...item, key: 'other', nameRu: 'Другая функция', mode: 'Testers' };
        list.flush([item, other]);
        await fixture.whenStable();
        expect(root.textContent).toContain(item.nameEn);
        const save = root.querySelector('button[type=submit]');
        if (!(save instanceof HTMLButtonElement)) {
            throw new Error('Expected save button');
        }
        expect(save.disabled).toBe(true);
        const select = fixture.debugElement.query(By.directive(FdUiSelectComponent)).injector.get(FdUiSelectComponent);
        select.value.set('Everyone');
        fixture.detectChanges();
        expect(save.disabled).toBe(false);

        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        await fixture.whenStable();
        expect(root.textContent).toContain(item.nameRu);
        expect(root.textContent).toContain(item.descriptionRu);
        expect(root.textContent).toContain('Для всех');
        save.click();
        fixture.detectChanges();
        const update = http.expectOne({ method: 'PUT', url: `${url}/${item.key}` });
        expect(update.request.body).toEqual({ mode: 'Everyone' });
        expect(root.textContent).toContain('Доступ закрыт для всех');
        expect(root.textContent).not.toContain('Готов к удалению');
        update.error(new ProgressEvent('offline'));
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelector('[role=alert]')?.textContent).toContain('Не удалось сохранить');
        });
        expect(root.textContent).toContain('Доступ закрыт для всех');

        save.click();
        http.expectOne({ method: 'PUT', url: `${url}/${item.key}` }).flush({ ...item, mode: 'Everyone', readyForRemoval: true });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.textContent).toContain('Готов к удалению');
        });
        expect(root.textContent).toContain('Доступ у всех, кто вошёл');
        expect(root.textContent).toContain(other.nameRu);
        expect(root.querySelectorAll('fd-admin-feature-card')).toHaveLength(2);
        expect(save.disabled).toBe(true);
    });
});
