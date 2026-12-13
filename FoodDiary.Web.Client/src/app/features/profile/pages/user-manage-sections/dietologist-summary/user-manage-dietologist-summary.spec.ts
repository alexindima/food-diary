import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { email, form, required } from '@angular/forms/signals';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { LocalizationService } from '../../../../../shared/i18n/localization.service';
import type { DietologistRelationship } from '../../../../../shared/models/dietologist.data';
import { optionalUtcInstant, utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId, optionalEntityId } from '../../../../../shared/models/semantics/entity-id';
import { createDietologistFormModel } from '../../../lib/user-manage-form.mapper';
import { UserManageDietologistSummaryComponent } from './user-manage-dietologist-summary';

describe('UserManageDietologistSummaryComponent', () => {
    it('builds invite action for empty relationship', async () => {
        const fixture = await createComponentAsync(null);
        const view = getProtectedView(fixture.componentInstance);

        expect(view.labelView()).toEqual({ key: 'USER_MANAGE.DIETOLOGIST_EMPTY_TITLE', params: null });
        expect(view.hintView()).toEqual({ key: 'USER_MANAGE.DIETOLOGIST_EMPTY_HINT', params: null });
        expect(view.summaryAction()).toEqual({
            fill: 'solid',
            variant: 'primary',
            icon: 'person_add',
            labelKey: 'USER_MANAGE.DIETOLOGIST_INVITE_ACTION',
            disabled: false,
            action: 'invite',
        });
        expect(view.showPendingStatus()).toBe(false);
    });

    it('builds pending relationship labels and revoke action', async () => {
        const relationship = createRelationship('Pending');
        const fixture = await createComponentAsync(relationship);
        const view = getProtectedView(fixture.componentInstance);

        expect(view.labelView()).toEqual({ key: 'USER_MANAGE.DIETOLOGIST_PENDING_TITLE', params: null });
        expect(view.hintView()).toEqual({
            key: 'USER_MANAGE.DIETOLOGIST_PENDING_HINT',
            params: { email: relationship.email },
        });
        expect(view.summaryAction().labelKey).toBe('USER_MANAGE.DIETOLOGIST_CANCEL_INVITE');
        expect(view.summaryAction().action).toBe('revoke');
        expect(view.showPendingStatus()).toBe(true);
    });

    it('builds connected relationship label and disconnect action', async () => {
        const relationship = createRelationship('Accepted');
        const fixture = await createComponentAsync(relationship);
        const view = getProtectedView(fixture.componentInstance);

        expect(view.labelView()).toEqual({
            key: 'USER_MANAGE.DIETOLOGIST_CONNECTED_INFO',
            params: { email: relationship.email },
        });
        expect(view.summaryAction().labelKey).toBe('USER_MANAGE.DIETOLOGIST_DISCONNECT_ACTION');
        expect(view.summaryAction().action).toBe('revoke');
        expect(view.showPendingStatus()).toBe(false);
    });

    it.each(['Pending', 'Accepted'] as const)(
        'clears the %s relationship date and returns to the invite form after removal',
        async status => {
            const fixture = await createComponentAsync(createRelationship(status));
            const host = fixture.nativeElement as HTMLElement;
            const summary = fixture.componentInstance;
            const date = status === 'Accepted' ? summary['acceptedDate'] : summary['expiresDate'];
            const label = status === 'Accepted' ? 'USER_MANAGE.DIETOLOGIST_CONNECTED_DATE' : 'USER_MANAGE.DIETOLOGIST_PENDING_EXPIRES';
            expect(date()).toContain('2026');
            expect(host.textContent).toContain(label);

            fixture.componentRef.setInput('dietologistRelationship', null);
            fixture.detectChanges();

            expect(date()).toBeNull();
            expect(host.textContent).not.toContain(label);
            expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_EMPTY_TITLE');
            expect(host.querySelector('.user-manage__dietologist-summary-button button')?.textContent).toContain(
                'USER_MANAGE.DIETOLOGIST_INVITE_ACTION',
            );
            expect(host.querySelector('input[type="email"]')).not.toBeNull();
        },
    );

    it('shows loading only for relationship actions', async () => {
        const fixture = await createComponentAsync(createRelationship('Accepted'), true);
        const view = getProtectedView(fixture.componentInstance);
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector('button');

        expect(view.summaryAction().disabled).toBe(true);
        expect(button?.getAttribute('aria-busy')).toBe('true');
    });
});

type DietologistSummaryActionView = {
    fill: 'outline' | 'solid';
    variant: 'primary' | 'secondary';
    icon: string;
    labelKey: string;
    disabled: boolean;
    action: 'invite' | 'revoke';
};

type DietologistLabelView = {
    key: string;
    params: Record<string, string | null | undefined> | null;
};

function getProtectedView(component: UserManageDietologistSummaryComponent): {
    labelView: () => DietologistLabelView;
    hintView: () => DietologistLabelView;
    summaryAction: () => DietologistSummaryActionView;
    showPendingStatus: () => boolean;
} {
    return component as unknown as {
        labelView: () => DietologistLabelView;
        hintView: () => DietologistLabelView;
        summaryAction: () => DietologistSummaryActionView;
        showPendingStatus: () => boolean;
    };
}

async function createComponentAsync(
    relationship: DietologistRelationship | null,
    isSavingDietologist = false,
): Promise<ComponentFixture<UserManageDietologistSummaryComponent>> {
    await TestBed.configureTestingModule({
        imports: [UserManageDietologistSummaryComponent],
        providers: [provideTranslateTesting(), { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } }],
    }).compileComponents();

    const fixture = TestBed.createComponent(UserManageDietologistSummaryComponent);
    fixture.componentRef.setInput(
        'dietologistForm',
        TestBed.runInInjectionContext(() =>
            form(signal(createDietologistFormModel()), path => {
                required(path.email);
                email(path.email);
            }),
        ),
    );
    fixture.componentRef.setInput('dietologistRelationship', relationship);
    fixture.componentRef.setInput('dietologistInviteEmailError', null);
    fixture.componentRef.setInput('isSavingDietologist', isSavingDietologist);
    fixture.detectChanges();
    return fixture;
}

function createRelationship(status: DietologistRelationship['status']): DietologistRelationship {
    return {
        invitationId: entityId<'dietologist-invitation'>('invitation-1'),
        status,
        email: 'diet@example.com',
        firstName: 'Diet',
        lastName: 'Doctor',
        dietologistUserId: optionalEntityId<'user'>(status === 'Accepted' ? 'dietologist-1' : null),
        permissions: {
            shareProfile: true,
            shareMeals: true,
            shareStatistics: true,
            shareWeight: true,
            shareWaist: true,
            shareGoals: true,
            shareHydration: true,
            shareFasting: true,
        },
        createdAtUtc: utcInstant('2026-05-01T00:00:00Z'),
        expiresAtUtc: utcInstant('2026-05-08T00:00:00Z'),
        acceptedAtUtc: optionalUtcInstant(status === 'Accepted' ? '2026-05-02T00:00:00Z' : null),
    };
}
