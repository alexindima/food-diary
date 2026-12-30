import { InjectionToken, type Signal, signal } from '@angular/core';
import type { Observable } from 'rxjs';

export const ASSISTANT_FEATURE = 'nutrition-assistant';

export const ASSISTANT_AVAILABLE = new InjectionToken<Signal<boolean>>('Nutrition assistant availability', {
    providedIn: 'root',
    factory: (): Signal<boolean> => signal(false),
});

export type AssistantConsent = 'granted' | 'not-granted' | 'disabled' | 'unknown';
export type ReadAssistantConsent = () => Observable<AssistantConsent>;
export const READ_ASSISTANT_CONSENT = new InjectionToken<ReadAssistantConsent>('ReadAssistantConsent');
