import { ElementRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router, Scroll } from '@angular/router';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DashboardMeasurementOrigin, trackMeasurementNavigation } from './dashboard-measurement-origin';

const CURRENT = 2;
const PRIOR = 1;
const ORIGINAL_TOP = 100;
const CURRENT_TOP = 175;
const INITIAL_SCROLL = 20;
const DASHBOARD_URL = '/dashboard';

function scroll(id = CURRENT): Scroll {
    return new Scroll(new NavigationEnd(id, DASHBOARD_URL, DASHBOARD_URL), null, null);
}

class MeasurementPage {
    public readonly viewport = document.createElement('main');
    public readonly root = document.createElement('section');
    public readonly card = document.createElement('article');
    public readonly loaded = signal(false);
    public readonly saveDraft = vi.fn();
    private readonly events = new Subject<Scroll | NavigationStart>();

    public constructor(previous: unknown, departing?: DashboardMeasurementOrigin) {
        this.viewport.className = 'fd-root__viewport';
        this.viewport.scrollTop = INITIAL_SCROLL;
        this.viewport.append(this.root);
        this.card.dataset['measurementKind'] = 'weight';
        this.root.append(this.card);
        vi.spyOn(this.card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, CURRENT_TOP));
        const current = {
            id: CURRENT,
            extras: { info: departing },
            trigger: 'popstate',
            previousNavigation: { extras: { info: previous } },
        };
        const router = { events: this.events.asObservable(), currentNavigation: (): typeof current => current };
        TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: router }] });
        TestBed.runInInjectionContext(() => {
            trackMeasurementNavigation(signal(new ElementRef(this.root)), this.loaded, this.saveDraft);
        });
        TestBed.tick();
    }

    public emit(event: Scroll | NavigationStart): void {
        this.events.next(event);
        TestBed.tick();
    }
}

function returningPage(): MeasurementPage {
    const origin = new DashboardMeasurementOrigin('weight');
    origin.top = ORIGINAL_TOP;
    return new MeasurementPage(origin);
}

describe('Dashboard measurement navigation', () => {
    it('captures the selected card position and saves the draft on departure', () => {
        const origin = new DashboardMeasurementOrigin('weight');
        const page = new MeasurementPage(null, origin);
        page.emit(new NavigationStart(CURRENT, '/weight-history'));
        expect(origin.top).toBe(CURRENT_TOP);
        expect(page.saveDraft).toHaveBeenCalledOnce();
    });

    it('restores the offset once after both the matching scroll and the refreshed card arrive', () => {
        const page = returningPage();
        page.emit(new NavigationStart(CURRENT, DASHBOARD_URL));
        page.emit(scroll(PRIOR));
        page.loaded.set(true);
        TestBed.tick();
        expect(page.viewport.scrollTop).toBe(INITIAL_SCROLL);
        page.loaded.set(false);
        page.emit(scroll());
        expect(page.viewport.scrollTop).toBe(INITIAL_SCROLL);
        page.loaded.set(true);
        TestBed.tick();
        expect(page.viewport.scrollTop).toBe(INITIAL_SCROLL + CURRENT_TOP - ORIGINAL_TOP);
        page.viewport.scrollTop = 0;
        page.emit(scroll());
        expect(page.viewport.scrollTop).toBe(0);
    });

    it.each([null, new DashboardMeasurementOrigin('weight')])('leaves an unrecorded return position alone (case %#)', previous => {
        const page = new MeasurementPage(previous);
        page.loaded.set(true);
        page.emit(scroll());
        expect(page.viewport.scrollTop).toBe(INITIAL_SCROLL);
    });

    it.each(['card', 'viewport'] as const)('leaves scroll alone if the %s is missing on return', missing => {
        const page = returningPage();
        if (missing === 'card') {
            page.card.remove();
        } else {
            page.root.remove();
        }
        page.loaded.set(true);
        page.emit(scroll());
        expect(page.viewport.scrollTop).toBe(INITIAL_SCROLL);
    });
});
