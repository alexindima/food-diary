import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { FdUiLoaderComponent } from './fd-ui-loader';

describe('FdUiLoaderComponent', () => {
    let fixture: ComponentFixture<FdUiLoaderComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [FdUiLoaderComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(FdUiLoaderComponent);
        fixture.detectChanges();
    });

    it('announces loading once without exposing the decorative spinner', () => {
        const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.getAttribute('aria-label')).toBe('Loading');
        expect(status?.querySelector('.fd-ui-loader__spinner')?.getAttribute('aria-hidden')).toBe('true');
    });
});
