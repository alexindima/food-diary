import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DashboardSetupFacade } from '../../lib/dashboard-setup.facade';
import { DashboardSetupCardComponent } from './dashboard-setup-card';

const GOALS_STEP = 3;

type SetupFacadeStub = {
    isSaving: ReturnType<typeof signal<boolean>>;
    dismissAsync: ReturnType<typeof vi.fn>;
};

describe('DashboardSetupCardComponent', () => {
    it('offers one action to open the setup dialog alongside the dismiss button', async () => {
        const { fixture, host } = await setupAsync();
        const card = fixture.debugElement.query(By.directive(FdUiCardComponent)).injector.get(FdUiCardComponent);
        expect(card.layout()).toBe('stack');
        expect(card.density()).toBe('compact');
        const primaryAction = vi.fn();
        fixture.componentInstance.primaryAction.subscribe(primaryAction);
        expect(host.querySelectorAll('button')).toHaveLength(2);
        const open = getButton(host, 'button[aria-haspopup="dialog"]');
        expect(open.textContent).toContain('DASHBOARD.INITIAL_SETUP.START');
        expect(host.textContent).toContain('DASHBOARD.INITIAL_SETUP.HINT');
        expect(host.querySelector('.fd-ui-caption')).toBeNull();
        open.click();
        expect(primaryAction).toHaveBeenCalledOnce();
    });

    it('shows the next action and the number of completed steps', async () => {
        const { fixture, host } = await setupAsync();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { DASHBOARD: { INITIAL_SETUP: { PROGRESS: '{{count}} of 3' } } });
        translate.use('en');
        fixture.componentRef.setInput('step', 2);
        fixture.detectChanges();
        expect(host.textContent).toContain('DASHBOARD.INITIAL_SETUP.WEIGHT_HINT');
        expect(host.textContent).toContain('DASHBOARD.INITIAL_SETUP.CONTINUE');
        expect(host.textContent).toContain('1 of 3');
        fixture.componentRef.setInput('step', GOALS_STEP);
        fixture.detectChanges();
        expect(host.textContent).toContain('DASHBOARD.INITIAL_SETUP.GOALS_HINT');
        expect(host.textContent).toContain('2 of 3');
    });

    it('prevents conflicting actions while dismissing the card', async () => {
        const { fixture, host, facade } = await setupAsync();
        const close = getButton(host, 'button[aria-label="DASHBOARD.INITIAL_SETUP.DISMISS"]');
        const open = getButton(host, 'button[aria-haspopup="dialog"]');
        close.click();
        expect(facade.dismissAsync).toHaveBeenCalledOnce();
        facade.isSaving.set(true);
        fixture.detectChanges();
        expect(close.disabled).toBe(true);
        expect(open.disabled).toBe(true);
        close.click();
        expect(facade.dismissAsync).toHaveBeenCalledOnce();
    });
});

function getButton(host: HTMLElement, selector: string): HTMLButtonElement {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing button: ${selector}`);
    }
    return button;
}

async function setupAsync(): Promise<{
    fixture: ComponentFixture<DashboardSetupCardComponent>;
    host: HTMLElement;
    facade: SetupFacadeStub;
}> {
    const facade = { isSaving: signal(false), dismissAsync: vi.fn() };
    await TestBed.configureTestingModule({
        imports: [DashboardSetupCardComponent],
        providers: [provideTranslateTesting(), { provide: DashboardSetupFacade, useValue: facade }],
    }).compileComponents();
    const fixture = TestBed.createComponent(DashboardSetupCardComponent);
    fixture.componentRef.setInput('step', 1);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement, facade };
}
