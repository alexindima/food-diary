import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { findDialogAction } from '../../../../../testing/dialog-actions';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FastingFacade } from '../../lib/fasting.facade';
import { FastingCheckInDialogComponent } from './fasting-check-in-dialog';

const DEFAULT_CHECK_IN_LEVEL = 3;
const OPENED_SESSION_ID = entityId<'fasting-session'>('opened-session');

describe('FastingCheckInDialogComponent', () => {
    let fixture: ComponentFixture<FastingCheckInDialogComponent>;
    let dialogRef: { close: ReturnType<typeof vi.fn> };
    let savedVersion: ReturnType<typeof signal<number>>;
    let saveCheckIn: ReturnType<typeof vi.fn>;
    let currentSession: ReturnType<typeof signal<{ id: typeof OPENED_SESSION_ID; checkIns: readonly string[] }>>;

    beforeEach(async () => {
        dialogRef = { close: vi.fn() };
        savedVersion = signal(0);
        saveCheckIn = vi.fn();
        currentSession = signal({ id: OPENED_SESSION_ID, checkIns: [] as readonly string[] });

        await TestBed.configureTestingModule({
            imports: [FastingCheckInDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: dialogRef },
                {
                    provide: FastingFacade,
                    useValue: {
                        checkInSavedVersion: savedVersion,
                        currentSession,
                        isSavingCheckIn: signal(false),
                        checkInError: signal(null),
                        isEnding: signal(false),
                        isUpdatingCycle: signal(false),
                        hungerLevel: signal(DEFAULT_CHECK_IN_LEVEL),
                        energyLevel: signal(DEFAULT_CHECK_IN_LEVEL),
                        moodLevel: signal(DEFAULT_CHECK_IN_LEVEL),
                        selectedSymptoms: signal<string[]>([]),
                        checkInNotes: signal(''),
                        saveCheckIn,
                    },
                },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(FastingCheckInDialogComponent);
        fixture.detectChanges();
    });

    it('delegates saving and closes after the save completes', () => {
        const save = findDialogAction(fixture.nativeElement as HTMLElement, 'FASTING.CHECK_IN.SAVE');
        expect(save.disabled).toBe(false);
        save.click();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(saveCheckIn).toHaveBeenCalledExactlyOnceWith(OPENED_SESSION_ID);

        savedVersion.set(1);
        fixture.detectChanges();

        expect(dialogRef.close).toHaveBeenCalledWith('saved');
    });

    it.each([
        { scenario: 'a replacement session', session: { id: entityId<'fasting-session'>('replacement'), checkIns: [] } },
        { scenario: 'a later check-in in the same session', session: { id: OPENED_SESSION_ID, checkIns: ['another-tab'] } },
    ])('does not transfer an open draft to $scenario', ({ session }) => {
        currentSession.set(session);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const save = findDialogAction(host, 'FASTING.CHECK_IN.SAVE');
        expect(save.disabled).toBe(true);
        expect(host.textContent).toContain('FASTING.SESSION_CHANGED');
        // A queued click must also be ignored by the handler after the session changes.
        fixture.componentInstance['save']();

        expect(saveCheckIn).not.toHaveBeenCalled();
        expect(fixture.componentInstance['saveError']()).toBe('FASTING.SESSION_CHANGED');
    });
});
