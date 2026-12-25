import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { GoalPresetPreference } from './goal-preset-preference';

describe('GoalPresetPreference', () => {
    const local = new Map<string, string>();
    const session = new Map<string, string>();
    const stores = { local, session };

    function openEditor(): GoalPresetPreference {
        return TestBed.runInInjectionContext(() => new GoalPresetPreference());
    }

    beforeEach(() => {
        local.clear();
        session.clear();
        session.set('userId', 'first');
        const storage: Pick<BrowserStorageService, 'getItem' | 'setItem'> = {
            getItem: (area, key) => stores[area].get(key) ?? null,
            setItem: (area, key, value) => {
                stores[area].set(key, value);
            },
        };
        TestBed.configureTestingModule({ providers: [{ provide: BrowserStorageService, useValue: storage }] });
    });

    it('remembers only the selected preset and allows an explicit return to custom', () => {
        expect(openEditor().read()).toBe('custom');
        openEditor().write('lowCarb');
        expect([...local.values()]).toEqual(['lowCarb']);
        expect(openEditor().read()).toBe('lowCarb');
        openEditor().write('custom');
        expect(openEditor().read()).toBe('custom');
    });

    it('isolates profiles and ignores late saves from the old editor', () => {
        const first = openEditor();
        first.write('classic');
        session.set('userId', 'second');
        const second = openEditor();
        expect(second.read()).toBe('custom');
        second.write('endurance');
        first.write('highCarb');
        expect(first.read()).toBe('custom');
        expect(second.read()).toBe('endurance');
        session.set('userId', 'first');
        expect(openEditor().read()).toBe('classic');
    });

    it.each(['oldPreset', 'constructor', '__proto__'])('ignores an unknown stored key %s', invalid => {
        local.set('fd_goals_macro_preset:first', invalid);
        expect(openEditor().read()).toBe('custom');
    });

    it('never shares a fallback key across anonymous sessions or impersonation', () => {
        local.set('userId', 'first');
        session.clear();
        openEditor().write('highCarb');
        session.set('userId', 'first');
        session.set('impersonationContext', 'active');
        openEditor().write('lowCarb');
        expect([...local.keys()]).toEqual(['userId']);
    });
});
