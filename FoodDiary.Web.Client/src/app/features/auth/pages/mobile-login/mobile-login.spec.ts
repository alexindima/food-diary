import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../testing/dom-testing';
import { AuthComponent } from '../../components/auth/auth';
import { MobileLoginComponent } from './mobile-login';

@Component({ selector: 'fd-auth', template: '' })
class AuthStub {
    public readonly page = input(false);
    public readonly initialMode = input.required<string>();
    public readonly initialReturnUrl = input.required<string>();
}

describe('MobileLoginComponent', () => {
    it('shows login with a dashboard return URL and scrolls the form into view', () => {
        stubScrollIntoView();
        const fixture = TestBed.configureTestingModule({ imports: [MobileLoginComponent] })
            .overrideComponent(MobileLoginComponent, { remove: { imports: [AuthComponent] }, add: { imports: [AuthStub] } })
            .createComponent(MobileLoginComponent);
        const host = fixture.nativeElement as HTMLElement;
        const content = host.querySelector<HTMLElement>('.mobile-login__content');
        if (content === null) {
            throw new Error('Missing login content');
        }
        const scroll = vi.spyOn(content, 'scrollIntoView').mockImplementation(() => {});
        fixture.detectChanges();

        const auth = fixture.debugElement.query(By.directive(AuthStub)).injector.get(AuthStub);
        expect(auth.page()).toBe(true);
        expect(auth.initialMode()).toBe('login');
        expect(auth.initialReturnUrl()).toBe('/dashboard');
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
    });
});
