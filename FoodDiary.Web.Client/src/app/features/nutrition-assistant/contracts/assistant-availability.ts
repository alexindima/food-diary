import { InjectionToken, type Signal, signal } from '@angular/core';

export const ASSISTANT_FEATURE = 'nutrition-assistant';

export const ASSISTANT_AVAILABLE = new InjectionToken<Signal<boolean>>('Nutrition assistant availability', {
    providedIn: 'root',
    factory: (): Signal<boolean> => signal(false),
});
