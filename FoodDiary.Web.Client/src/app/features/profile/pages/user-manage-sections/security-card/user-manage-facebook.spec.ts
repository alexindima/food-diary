import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { FacebookAuthorizationService } from '../../../../../shared/auth/facebook-authorization.service';
import { UserManageFacebookComponent } from './user-manage-facebook';

describe('Facebook in profile security', () => {
    it('hides unavailable connections, respects unsaved edits and starts only by explicit action', () => {
        const status = new Subject<boolean | null>();
        const request = new Subject<void>();
        const start = vi.fn().mockReturnValueOnce(request).mockReturnValueOnce(of(undefined));
        TestBed.configureTestingModule({
            imports: [UserManageFacebookComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FacebookAuthorizationService, useValue: { start, status: vi.fn().mockReturnValue(status) } },
            ],
        });
        const fixture = TestBed.createComponent(UserManageFacebookComponent);
        fixture.componentRef.setInput('unsavedChanges', true);
        const host = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        expect(host.hidden).toBe(true);
        expect(host.querySelector('button')).toBeNull();
        status.next(false);
        fixture.detectChanges();
        const button = host.querySelector('[data-testid="facebook-link"] button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected Facebook action');
        }
        expect(button.disabled).toBe(true);
        expect(host.textContent).toContain('AUTH.FACEBOOK.SAVE_FIRST');
        fixture.componentInstance['link']();
        expect(start).not.toHaveBeenCalled();
        fixture.componentRef.setInput('unsavedChanges', false);
        fixture.detectChanges();
        expect(button.disabled).toBe(false);
        button.click();
        fixture.componentInstance['link']();
        expect(start).toHaveBeenCalledOnce();
        expect(start).toHaveBeenCalledWith('link');
        request.error(new Error('private detail'));
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('AUTH.FACEBOOK.FAILED');
        expect(host.textContent).not.toContain('private detail');
        button.click();
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(start).toHaveBeenCalledTimes(2);
        status.next(true);
        fixture.detectChanges();
        expect(host.textContent).toContain('USER_MANAGE.METHOD_CONNECTED');
        expect(host.querySelector('button')).toBeNull();
        fixture.componentInstance['link']();
        expect(start).toHaveBeenCalledTimes(2);
    });
});
