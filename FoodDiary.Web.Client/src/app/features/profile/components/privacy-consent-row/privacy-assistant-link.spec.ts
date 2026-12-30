import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { AuthService } from '../../../../services/auth.service';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { READ_ASSISTANT_CONSENT } from '../../../nutrition-assistant/contracts/assistant-availability';
import { PrivacyAssistantLinkComponent } from './privacy-assistant-link';

it('waits for navigation to settle before reading consent for the active account', async () => {
    const currentNavigation = signal<{ id: number } | null>({ id: 1 });
    const read = vi.fn(() => of('granted'));
    TestBed.configureTestingModule({
        providers: [
            { provide: Router, useValue: { currentNavigation } },
            { provide: AuthService, useValue: { getUserId: signal('owner'), getSessionKey: signal('session') } },
            { provide: PrivacyConsentFacade, useValue: { state: signal(null) } },
            { provide: READ_ASSISTANT_CONSENT, useValue: read },
        ],
    });
    const link = TestBed.runInInjectionContext(() => new PrivacyAssistantLinkComponent());
    TestBed.tick();
    expect(read).not.toHaveBeenCalled();
    currentNavigation.set(null);
    TestBed.tick();
    await vi.waitFor(() => {
        expect(link['status']()).toBe('granted');
    });
    expect(read).toHaveBeenCalledOnce();
});
