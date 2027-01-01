import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AiPhotoResultHeaderComponent } from './ai-photo-result-header';

describe('AiPhotoResultHeaderComponent', () => {
    it('keeps dismissal available as the photo loads and only offers the label toggle once there are labels', () => {
        TestBed.configureTestingModule({ imports: [AiPhotoResultHeaderComponent], providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(AiPhotoResultHeaderComponent);
        const host = fixture.nativeElement as HTMLElement;
        const toggled = vi.fn();
        const dismissed = vi.fn();
        fixture.componentInstance.annotationsToggled.subscribe(toggled);
        fixture.componentInstance.dismissed.subscribe(dismissed);
        fixture.componentRef.setInput('titleKey', 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESULTS_TITLE');
        fixture.componentRef.setInput('photo', true);
        fixture.componentRef.setInput('hasAnnotations', false);
        fixture.componentRef.setInput('annotationsVisible', true);
        fixture.detectChanges();

        const close = host.querySelector<HTMLButtonElement>('.ai-photo-result__dismiss button');
        if (!(close instanceof HTMLButtonElement)) {
            throw new Error('Missing dismiss button');
        }
        expect(host.querySelector('.ai-photo-result__annotation-toggle')).toBeNull();
        fixture.componentRef.setInput('hasAnnotations', true);
        fixture.detectChanges();
        const toggle = host.querySelector<HTMLButtonElement>('.ai-photo-result__annotation-toggle button');
        if (!(toggle instanceof HTMLButtonElement)) {
            throw new Error('Missing annotation toggle');
        }
        toggle.click();
        expect(toggled).toHaveBeenCalledOnce();
        expect(dismissed).not.toHaveBeenCalled();

        fixture.componentRef.setInput('photo', false);
        fixture.detectChanges();
        expect(host.querySelector('.ai-photo-result__annotation-toggle')).toBeNull();
        expect(host.querySelector('.ai-photo-result__short-title')).toBeNull();
        close.click();
        expect(dismissed).toHaveBeenCalledOnce();
    });
});
