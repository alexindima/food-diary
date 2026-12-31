import { BreakpointObserver, type BreakpointState } from '@angular/cdk/layout';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_MOBILE_VIEWPORT_QUERY } from '../../config/runtime-ui.tokens';
import { ViewportService } from './viewport.service';

const MOBILE_QUERY = '(max-width: 600px)';
const RAIL_QUERY = '(width > 768px) and (width <= 1024px)';

let breakpointState$: Subject<BreakpointState>;
let breakpointObserver: { observe: ReturnType<typeof vi.fn> };
let originalMatchMediaDescriptor: PropertyDescriptor | undefined;

beforeEach(() => {
    breakpointState$ = new Subject<BreakpointState>();
    breakpointObserver = {
        observe: vi.fn().mockReturnValue(breakpointState$),
    };
    originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    mockMatchMedia(false);
});

afterEach(() => {
    if (originalMatchMediaDescriptor === undefined) {
        delete (window as Partial<Window>).matchMedia;
        return;
    }

    Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor);
});

describe('ViewportService', () => {
    it('uses initial browser match and observes viewport changes', () => {
        mockMatchMedia(true);
        const service = setup('browser');

        expect(breakpointObserver.observe).toHaveBeenCalledWith(MOBILE_QUERY);
        expect(service.isMobile()).toBe(true);

        breakpointState$.next({ matches: false, breakpoints: {} });
        expect(service.isMobile()).toBe(false);
    });

    it('tracks the sidebar range independently of the mobile viewport', () => {
        const rail = new Subject<BreakpointState>();
        breakpointObserver.observe.mockImplementation((query: string) => (query === RAIL_QUERY ? rail : breakpointState$));
        const service = setup('browser');

        rail.next({ matches: true, breakpoints: {} });
        expect(service.isSidebarRail()).toBe(true);
        expect(service.isMobile()).toBe(false);

        rail.next({ matches: false, breakpoints: {} });
        breakpointState$.next({ matches: true, breakpoints: {} });
        expect(service.isSidebarRail()).toBe(false);
        expect(service.isMobile()).toBe(true);
    });

    it('uses non-mobile initial value outside browser platform', () => {
        const matchMedia = mockMatchMedia(false);
        const service = setup('server');

        expect(service.isMobile()).toBe(false);
        expect(service.isSidebarRail()).toBe(false);
        expect(matchMedia).not.toHaveBeenCalled();
    });
});

function mockMatchMedia(matches: boolean): ReturnType<typeof vi.fn> {
    const matchMedia = vi.fn().mockReturnValue({ matches });
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: matchMedia,
    });
    return matchMedia;
}

function setup(platformId: object | string): ViewportService {
    TestBed.configureTestingModule({
        providers: [
            ViewportService,
            { provide: BreakpointObserver, useValue: breakpointObserver },
            { provide: PLATFORM_ID, useValue: platformId },
            { provide: APP_MOBILE_VIEWPORT_QUERY, useValue: MOBILE_QUERY },
        ],
    });

    const service = TestBed.inject(ViewportService);
    return service;
}
