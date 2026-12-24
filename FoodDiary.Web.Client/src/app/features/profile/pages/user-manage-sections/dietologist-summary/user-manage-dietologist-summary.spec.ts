import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { email, form, required } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { DietologistRelationship } from '../../../../../shared/models/dietologist.data';
import { optionalUtcInstant, utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId, optionalEntityId } from '../../../../../shared/models/semantics/entity-id';
import { createDietologistFormModel } from '../../../lib/user-manage-form.mapper';
import { formatUserManageDate } from '../../user-manage/user-manage-lib/user-manage-date.mapper';
import { UserManageDietologistSummaryComponent } from './user-manage-dietologist-summary';

describe('UserManageDietologistSummaryComponent', () => {
    it('renders the invitation field and its error without a relationship', async () => {
        const fixture = await createComponentAsync(null);
        const host = fixture.nativeElement as HTMLElement;

        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_EMPTY_TITLE');
        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_EMPTY_HINT');
        expect(host.querySelector('input[type="email"]')).toBeInstanceOf(HTMLInputElement);

        fixture.componentRef.setInput('dietologistInviteEmailError', 'Invalid email');
        fixture.detectChanges();

        expect(host.textContent).toContain('Invalid email');
    });

    it('shows the pending email and expiration without an editable address or name', async () => {
        const fixture = await createComponentAsync(createRelationship('Pending'));
        const host = fixture.nativeElement as HTMLElement;

        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_PENDING_TITLE');
        expect(host.textContent).toContain('diet@example.com');
        expect(host.textContent).not.toContain('Diet Doctor');
        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_PENDING_EXPIRES');
        expect(host.querySelector('input')).toBeNull();
    });

    it('replaces the pending invitation with the connected name and initials, then restores the form on removal', async () => {
        const fixture = await createComponentAsync(createRelationship('Pending'));
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentRef.setInput('dietologistRelationship', {
            ...createRelationship('Accepted'),
            firstName: ' Марина ',
            lastName: 'иванова ',
        });
        fixture.detectChanges();

        expect(host.querySelector('.avatar')?.textContent.trim()).toBe('МИ');
        expect(host.textContent).toContain('Марина иванова');
        expect(host.textContent).toContain('diet@example.com');
        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_CONNECTED_SINCE');
        expect(host.textContent).not.toContain('USER_MANAGE.DIETOLOGIST_PENDING_EXPIRES');
        expect(host.querySelector('input')).toBeNull();

        fixture.componentRef.setInput('dietologistRelationship', null);
        fixture.detectChanges();

        expect(host.textContent).not.toContain('diet@example.com');
        expect(host.textContent).not.toContain('USER_MANAGE.DIETOLOGIST_CONNECTED_SINCE');
        expect(host.querySelector('input[type="email"]')).toBeInstanceOf(HTMLInputElement);
    });

    it('falls back to a single email or the connected status when the name is missing', async () => {
        const relationship = { ...createRelationship('Accepted'), firstName: ' ', lastName: null, acceptedAtUtc: null };
        const fixture = await createComponentAsync(relationship);
        const host = fixture.nativeElement as HTMLElement;

        expect(host.textContent.match(/diet@example\.com/g)).toHaveLength(1);
        expect(host.textContent).not.toContain('USER_MANAGE.DIETOLOGIST_CONNECTED_SINCE');

        fixture.componentRef.setInput('dietologistRelationship', { ...relationship, email: null });
        fixture.detectChanges();

        expect(host.textContent).toContain('USER_MANAGE.DIETOLOGIST_STATUS_CONNECTED');
    });

    it.each(['Pending', 'Accepted'] as const)('updates the %s date when switching language', async status => {
        const relationship = createRelationship(status);
        const fixture = await createComponentAsync(relationship);
        const host = fixture.nativeElement as HTMLElement;
        const translate = TestBed.inject(TranslateService);
        const date = status === 'Accepted' ? relationship.acceptedAtUtc : relationship.expiresAtUtc;
        const key = status === 'Accepted' ? 'DIETOLOGIST_CONNECTED_SINCE' : 'DIETOLOGIST_PENDING_EXPIRES';

        for (const language of ['en', 'ru']) {
            translate.setTranslation(language, { USER_MANAGE: { [key]: '{{date}}' } });
            await firstValueFrom(translate.use(language));
            fixture.detectChanges();
            expect(host.textContent).toContain(formatUserManageDate(date, language));
        }
    });
});

async function createComponentAsync(
    relationship: DietologistRelationship | null,
): Promise<ComponentFixture<UserManageDietologistSummaryComponent>> {
    await TestBed.configureTestingModule({
        imports: [UserManageDietologistSummaryComponent],
        providers: [provideTranslateTesting()],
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
