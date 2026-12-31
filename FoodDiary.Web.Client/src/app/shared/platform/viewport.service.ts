import { BreakpointObserver } from '@angular/cdk/layout';
import { inject, Service, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, map } from 'rxjs';

import { APP_MOBILE_VIEWPORT_QUERY } from '../../config/runtime-ui.tokens';
import { BrowserWindowService } from './browser-window.service';

@Service()
export class ViewportService {
    private readonly breakpointObserver = inject(BreakpointObserver);
    private readonly browserWindow = inject(BrowserWindowService);
    public readonly isMobile = this.observe(inject(APP_MOBILE_VIEWPORT_QUERY));
    public readonly isSidebarRail = this.observe('(width > 768px) and (width <= 1024px)');

    private observe(query: string): Signal<boolean> {
        return toSignal(
            this.breakpointObserver.observe(query).pipe(
                map(result => result.matches),
                distinctUntilChanged(),
            ),
            { initialValue: this.browserWindow.matchMedia(query)?.matches ?? false },
        );
    }
}
