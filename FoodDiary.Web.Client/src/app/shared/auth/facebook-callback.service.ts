import { inject, Service } from '@angular/core';

import { BrowserWindowService } from '../platform/browser-window.service';

const callbackPath = '/auth/facebook/callback';

/** Capture the response before routing, telemetry and the first API requests. Never persist the authorization code. */
@Service()
export class FacebookCallbackService {
    private readonly browser = inject(BrowserWindowService);
    private response: URLSearchParams | null = null;

    public capture(): void {
        const path = this.browser.getPathname();
        if (path !== callbackPath && path !== `${callbackPath}/`) {
            return;
        }
        const search = this.browser.getSearch();
        try {
            this.browser.replaceCurrentUrl(callbackPath);
        } catch {
            if (search !== null && search.length > 0) {
                this.browser.navigateCurrentTab(callbackPath);
            }
            return;
        }
        this.response = new URLSearchParams(search ?? '');
    }

    public take(): URLSearchParams | null {
        const response = this.response;
        this.response = null;
        return response;
    }
}
