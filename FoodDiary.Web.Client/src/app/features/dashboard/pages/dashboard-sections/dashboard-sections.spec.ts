import { NO_ERRORS_SCHEMA, type Type } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { buildDashboardBlockState } from '../dashboard-lib/dashboard-view-state.mapper';
import { DashboardAdviceBlockComponent } from './dashboard-advice-block/dashboard-advice-block';
import { DashboardBlockComponent } from './dashboard-block/dashboard-block';
import { DashboardCycleBlockComponent } from './dashboard-cycle-block/dashboard-cycle-block';
import { DashboardHydrationBlockComponent } from './dashboard-hydration-block/dashboard-hydration-block';
import { DashboardQuickAddComponent } from './dashboard-quick-add/dashboard-quick-add';
import { DashboardTdeeBlockComponent } from './dashboard-tdee-block/dashboard-tdee-block';
import { DashboardTrendBlockComponent } from './dashboard-trend-block/dashboard-trend-block';

const sections: Array<{ component: Type<unknown>; content: string; inputs: Record<string, unknown> }> = [
    {
        component: DashboardHydrationBlockComponent,
        content: 'fd-hydration-card',
        inputs: { isLoading: false, cardState: { total: 800, goal: 2200 }, canAdd: true },
    },
    {
        component: DashboardCycleBlockComponent,
        content: 'fd-cycle-summary-card',
        inputs: { cardState: { cycle: null, predictions: null }, referenceDate: new Date('2026-10-29T00:00:00') },
    },
    {
        component: DashboardTrendBlockComponent,
        content: 'fd-weight-trend-card',
        inputs: { cardClass: '', day: '2026-10-29', current: 72, change: -1, points: [] },
    },
    { component: DashboardTdeeBlockComponent, content: 'fd-tdee-insight-card', inputs: { insight: null } },
    { component: DashboardAdviceBlockComponent, content: 'fd-daily-advice-card', inputs: { advice: null } },
];

describe('Dashboard section rendering', () => {
    // Keep real section templates while isolating their children. Manual defer mode
    // reproduces cards below the viewport before any scroll or idle trigger fires.
    it.each(sections)('renders $content immediately from the available snapshot', async ({ component, content, inputs }) => {
        await configureSectionAsync(component);
        const fixture = TestBed.createComponent(component);
        for (const [key, value] of Object.entries({
            shouldRender: true,
            state: buildDashboardBlockState({ blockId: 'hydration', editing: false, isVisible: true, canToggle: true, ariaLabel: null }),
            ...inputs,
        })) {
            fixture.componentRef.setInput(key, value);
        }
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector(content), 'Dashboard content must exist before scrolling').not.toBeNull();
        expect(host.querySelector('fd-ui-loader')).toBeNull();

        const live = host.querySelector(content);
        const state = buildDashboardBlockState({ blockId: 'hydration', editing: false, isVisible: true, canToggle: true, ariaLabel: null });
        fixture.componentRef.setInput('state', { ...state, loading: 'refreshing' });
        fixture.detectChanges();
        expect(host.querySelector(content)).toBe(live);
        expect(host.querySelector('.fd-ui-card[aria-busy="true"]')).not.toBeNull();
        expect(host.querySelector('[data-skeleton], fd-ui-loader')).toBeNull();
        fixture.componentRef.setInput('state', { ...state, loading: 'initial' });
        fixture.detectChanges();
        expect(host.querySelector('.preview')).toBeNull();
        expect(host.querySelector('.fd-ui-card__content[inert] [data-skeleton]')).not.toBeNull();
        expect(host.querySelector('fd-ui-loader')).toBeNull();

        fixture.componentRef.setInput('shouldRender', false);
        fixture.detectChanges();
        expect(host.querySelector(content)).toBeNull();
    });

    it('renders quick add without waiting for an idle trigger', async () => {
        await configureSectionAsync(DashboardQuickAddComponent);
        const fixture = TestBed.createComponent(DashboardQuickAddComponent);
        fixture.detectChanges();

        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ai-input-action-bar')).not.toBeNull();
    });
});

async function configureSectionAsync(component: Type<unknown>): Promise<void> {
    await TestBed.configureTestingModule({
        imports: [component],
        providers: [provideRouter([]), provideTranslateTesting()],
        deferBlockBehavior: DeferBlockBehavior.Manual,
    })
        .overrideComponent(component, { set: { imports: [TranslatePipe, DashboardBlockComponent], schemas: [NO_ERRORS_SCHEMA] } })
        .compileComponents();
}

it.each([DashboardTrendBlockComponent, DashboardTdeeBlockComponent])('only toggles %s while editing the layout', async section => {
    const component: Type<DashboardTrendBlockComponent | DashboardTdeeBlockComponent> = section;
    await configureSectionAsync(component);
    const fixture = TestBed.createComponent(component);
    const toggled = vi.fn();
    fixture.componentInstance.blockToggle.subscribe(toggled);
    const state = {
        blockId: section === DashboardTrendBlockComponent ? ('weight' as const) : ('tdee' as const),
        isVisible: true,
        canToggle: true,
        ariaLabel: null,
    };
    for (const [key, value] of Object.entries({
        shouldRender: true,
        ...sections.find(entry => entry.component === section)?.inputs,
    })) {
        fixture.componentRef.setInput(key, value);
    }
    fixture.componentRef.setInput('state', buildDashboardBlockState({ ...state, editing: false }));
    fixture.detectChanges();
    const block = fixture.debugElement.query(By.directive(DashboardBlockComponent));
    block.triggerEventHandler('blockActivated', new Event('click'));
    expect(toggled).not.toHaveBeenCalled();
    fixture.componentRef.setInput('state', buildDashboardBlockState({ ...state, editing: true }));
    fixture.detectChanges();
    (block.nativeElement as HTMLElement).click();
    expect(toggled).toHaveBeenCalledOnce();
});
