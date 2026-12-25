import { inject } from '@angular/core';

import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { MACRO_PRESETS, type MacroPresetKey } from './goals.facade';

/** Remember only a preset name. The saved nutrition targets remain authoritative. */
export class GoalPresetPreference {
    private readonly storage = inject(BrowserStorageService);
    private readonly owner = this.storage.getItem('session', 'userId')?.trim();

    public read(): MacroPresetKey {
        const key = this.storageKey();
        if (key === null) {
            return 'custom';
        }
        const saved = this.storage.getItem('local', key);
        return Object.values(MACRO_PRESETS).find(preset => preset.key === saved)?.key ?? 'custom';
    }

    public write(preset: MacroPresetKey): void {
        const key = this.storageKey();
        if (key !== null) {
            this.storage.setItem('local', key, preset);
        }
    }

    private storageKey(): string | null {
        // A pending save can finish after the tab switches accounts.
        if (this.owner === undefined || this.owner === '' || this.storage.getItem('session', 'userId') !== this.owner) {
            return null;
        }
        return this.storage.getItem('session', 'impersonationContext') === null ? `fd_goals_macro_preset:${this.owner}` : null;
    }
}
