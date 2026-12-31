import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ClientDashboardHeaderComponent } from './client-dashboard-header';
import { ClientDashboardMetricListComponent } from './client-dashboard-metric-list';
import { ClientDashboardNoticesComponent } from './client-dashboard-notices';

describe('Client dashboard sections', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: provideTranslateTesting() });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            DIETOLOGIST: { CLIENT_DASHBOARD: { DETAILS_LOADING: 'Refreshing', PARTIAL_LOAD_ERROR: 'Some details unavailable' } },
            METRICS: { TITLE: 'Body measurements', WEIGHT: 'Weight' },
        });
        translate.use('en');
    });

    it('shows the client details together and removes them when they are no longer shared', () => {
        const fixture = TestBed.createComponent(ClientDashboardHeaderComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('title', 'Alex');
        ref.setInput('email', 'alex@example.com');
        ref.setInput('chips', ['180 cm', 'Moderate']);
        ref.setInput('show', true);
        fixture.detectChanges();
        expect(root.querySelector('h1')?.textContent).toBe('Alex');
        expect(root.textContent).toContain('alex@example.com');
        expect([...root.querySelectorAll('.client-dashboard__chip')].map(chip => chip.textContent.trim())).toEqual(['180 cm', 'Moderate']);
        ref.setInput('show', false);
        fixture.detectChanges();
        expect(root.textContent.trim()).toBe('');
    });

    it('only displays a metric card when there are shared values', () => {
        const fixture = TestBed.createComponent(ClientDashboardMetricListComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        fixture.detectChanges();
        expect(root.querySelector('fd-ui-card')).toBeNull();
        ref.setInput('titleKey', 'METRICS.TITLE');
        ref.setInput('wide', true);
        ref.setInput('tiles', [{ labelKey: 'METRICS.WEIGHT', value: '72 kg' }]);
        fixture.detectChanges();
        expect(root.querySelector('h2')?.textContent).toBe('Body measurements');
        const metrics = root.querySelector('.client-dashboard__metrics--wide');
        expect(metrics?.textContent).toContain('Weight');
        expect(metrics?.textContent).toContain('72 kg');
    });

    it('clears the loading notice independently of a section failure', () => {
        const fixture = TestBed.createComponent(ClientDashboardNoticesComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('detailsLoading', true);
        ref.setInput('sectionLoadError', 'DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR');
        fixture.detectChanges();
        expect(root.textContent).toContain('Refreshing');
        ref.setInput('detailsLoading', false);
        fixture.detectChanges();
        expect(root.textContent.trim()).toBe('Some details unavailable');
        ref.setInput('sectionLoadError', null);
        fixture.detectChanges();
        expect(root.textContent.trim()).toBe('');
    });
});
