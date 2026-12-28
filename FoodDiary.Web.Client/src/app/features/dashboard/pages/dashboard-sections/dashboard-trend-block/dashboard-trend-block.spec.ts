import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { assert, describe, expect, it, type MockInstance, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { DashboardMeasurementOrigin } from '../../../lib/dashboard-measurement-origin';
import { buildDashboardBlockState } from '../../dashboard-lib/dashboard-view-state.mapper';
import { DashboardTrendBlockComponent } from './dashboard-trend-block';

describe('Dashboard trend navigation', () => {
    for (const route of ['/weight-history', '/waist-history']) {
        it(`keeps the ${route} card stationary on hover and keyboard focus`, async () => {
            const { fixture } = await setupAsync(false, route);
            const shell = (fixture.nativeElement as HTMLElement).querySelector('.dashboard-card-shell');
            assert.instanceOf(shell, HTMLElement);
            expect(shell.style.cursor).not.toBe('pointer');
            shell.dispatchEvent(new MouseEvent('mouseenter'));
            expect(shell.style.transform).toBe('');
            shell.dispatchEvent(new MouseEvent('mouseleave'));
            shell.querySelector('a')?.focus();
            expect(shell.style.transform).toBe('');
            expect(shell.style.boxShadow).toBe('');
        });

        it(`exposes ${route} as a native keyboard-accessible history link`, async () => {
            const { fixture } = await setupAsync(false, route);
            const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.weight-trend-card__history');
            expect(link?.getAttribute('href')).toBe(`${route}?date=2026-05-18`);
            expect(link?.tabIndex).toBe(0);
            expect(link?.textContent).toContain('WEIGHT_TREND_CARD.HISTORY');
            expect((fixture.nativeElement as HTMLElement).querySelector('[role="button"]')).toBeNull();
        });
    }
    it('removes a hidden block from the DOM', async () => {
        const { fixture } = await setupAsync(false, '/weight-history');
        fixture.componentRef.setInput('shouldRender', false);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('a')).toBeNull();
    });
    it.each(['/weight-history', '/waist-history'])('opens %s in one click with the dashboard date and originating card', async route => {
        const { fixture, navigate } = await setupAsync(false, route);
        const host = fixture.nativeElement as HTMLElement;
        const kind = route === '/weight-history' ? 'weight' : 'length';
        const link = host.querySelector('a.weight-trend-card__history');
        assert.instanceOf(link, HTMLAnchorElement);
        expect(link.closest('[data-measurement-kind]')?.getAttribute('data-measurement-kind')).toBe(kind);
        link.click();
        fixture.detectChanges();
        expect(host.querySelector('fd-measurement-panel')).toBeNull();
        expect(navigate).toHaveBeenCalledOnce();
        const [target, options] = requiredItem(navigate.mock.calls, 0);
        expect(target.toString()).toBe(`${route}?date=2026-05-18`);
        expect(options?.info).toEqual(new DashboardMeasurementOrigin(kind));
    });

    it.each(['/weight-history', '/waist-history'])('opens the add editor for %s without also opening history', async route => {
        const { fixture, navigate } = await setupAsync(false, route);
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('.weight-trend-card__action button')?.click();
        fixture.detectChanges();
        const input = host.querySelector('.measurement-entry input');
        assert.instanceOf(input, HTMLInputElement);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('.measurement-entry input')).toBeNull();
        expect(document.activeElement).toBe(host.querySelector('.weight-trend-card__action button'));
        expect(navigate).not.toHaveBeenCalled();
    });

    it('only toggles visibility while editing the dashboard', async () => {
        const { component, fixture, navigate } = await setupAsync(true, '/weight-history');
        const toggle = vi.fn();
        component.blockToggle.subscribe(toggle);
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="button"]')?.click();
        expect(toggle).toHaveBeenCalledOnce();
        expect(navigate).not.toHaveBeenCalled();
    });
});

async function setupAsync(
    editing: boolean,
    route: string,
): Promise<{
    component: DashboardTrendBlockComponent;
    fixture: ComponentFixture<DashboardTrendBlockComponent>;
    navigate: MockInstance<Router['navigateByUrl']>;
}> {
    await TestBed.configureTestingModule({
        imports: [DashboardTrendBlockComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(DashboardTrendBlockComponent);
    fixture.componentRef.setInput('actionRoute', route);
    for (const [key, value] of Object.entries({
        shouldRender: true,
        day: '2026-05-18',
        measurementKind: route === '/weight-history' ? 'weight' : 'length',
        cardClass: '',
        current: null,
        change: null,
        points: [],
        isLoading: false,
    })) {
        fixture.componentRef.setInput(key, value);
    }
    fixture.componentRef.setInput(
        'state',
        buildDashboardBlockState({
            blockId: 'weight',
            editing,
            isVisible: true,
            canToggle: true,
            ariaLabel: null,
        }),
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture.detectChanges();
    return { component: fixture.componentInstance, fixture, navigate };
}
