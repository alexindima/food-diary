import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthComponent } from '../../components/auth/auth';
import { AuthLegalLinksComponent } from '../../components/auth/auth-legal-links/auth-legal-links';
import { AuthDialogComponent } from './auth-dialog';

@Component({
    selector: 'fd-auth',
    template: '',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class AuthDialogAuthStubComponent {
    public readonly initialMode = input<'login' | 'register'>('login');
    public readonly initialPasswordReset = input(false);
    public readonly initialReturnUrl = input<string | null>(null);
    public readonly initialAdminReturnUrl = input<string | null>(null);
}

describe('AuthDialogComponent', () => {
    it('opens login with no redirect or contextual prompt when launched without dialog data', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        TestBed.overrideComponent(AuthDialogComponent, {
            remove: { imports: [AuthComponent] },
            add: { imports: [AuthDialogAuthStubComponent] },
        });

        const fixture = TestBed.createComponent(AuthDialogComponent);
        fixture.detectChanges();

        const auth = fixture.debugElement.query(By.directive(AuthDialogAuthStubComponent)).injector.get(AuthDialogAuthStubComponent);
        expect(auth.initialMode()).toBe('login');
        expect(auth.initialReturnUrl()).toBeNull();
        expect(auth.initialAdminReturnUrl()).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('.auth-dialog__context')).toBeNull();
    });

    it('should render auth component with dialog data and close from custom close button', () => {
        const dialogRefSpy = { close: vi.fn() };

        TestBed.configureTestingModule({
            imports: [AuthDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: dialogRefSpy },
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        mode: 'register',
                        messageKey: 'PUBLIC_RECIPES.SIGN_IN_TO_SAVE',
                        returnUrl: '/meals',
                        adminReturnUrl: '/admin/users',
                    },
                },
            ],
        });
        TestBed.overrideComponent(AuthDialogComponent, {
            remove: { imports: [AuthComponent] },
            add: { imports: [AuthDialogAuthStubComponent] },
        });

        const fixture: ComponentFixture<AuthDialogComponent> = TestBed.createComponent(AuthDialogComponent);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const closeButton = root.querySelector<HTMLButtonElement>('.auth-dialog__close');
        const authStub = fixture.debugElement.query(By.directive(AuthDialogAuthStubComponent))
            .componentInstance as AuthDialogAuthStubComponent;

        expect(closeButton?.getAttribute('aria-label')).toBe('COMMON.CLOSE');
        expect(root.querySelector('.auth-dialog__context')?.textContent).toContain('PUBLIC_RECIPES.SIGN_IN_TO_SAVE');
        expect(authStub.initialMode()).toBe('register');
        expect(authStub.initialReturnUrl()).toBe('/meals');
        expect(authStub.initialAdminReturnUrl()).toBe('/admin/users');

        closeButton?.click();

        expect(dialogRefSpy.close).toHaveBeenCalledOnce();
    });
});

it('points both registration links at the Russian legal documents', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting({ lang: 'ru' })] });
    const fixture = TestBed.createComponent(AuthLegalLinksComponent);
    fixture.componentRef.setInput('registration', true);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(Array.from(root.querySelectorAll('a'), link => link.getAttribute('href'))).toEqual([
        '/ru/terms-of-service',
        '/ru/privacy-policy',
    ]);
});
