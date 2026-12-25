import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { NEVER } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../dietologist/contracts/relationship-actions';
import { ProfileDietologistFacade } from './profile-dietologist.facade';
import { ProfileManageFacade } from './profile-manage.facade';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from './user-manage.config';

describe('ProfileDietologistFacade invitation presets', () => {
    it('retains the email and applies locally until the invitation is sent', () => {
        const { facade, invite, updatePermissions } = setup(null);
        const email = 'coach@example.test';
        facade.dietologistForm.email().value.set(email);
        facade.applyInvitationPreset('nutrition');
        const permissions = {
            shareProfile: false,
            shareMeals: true,
            shareStatistics: true,
            shareWeight: false,
            shareWaist: false,
            shareGoals: false,
            shareHydration: false,
            shareFasting: false,
        };
        expect(facade.dietologistPermissions()).toEqual(permissions);
        expect(invite).not.toHaveBeenCalled();
        expect(updatePermissions).not.toHaveBeenCalled();
        facade.inviteDietologist();
        expect(invite).toHaveBeenCalledExactlyOnceWith({ dietologistEmail: email, permissions });
        facade.applyInvitationPreset('all');
        expect(facade.dietologistPermissions()).toEqual(permissions);
    });

    it('lets the user customize permissions after a preset and reset to all', () => {
        const { facade, invite, updatePermissions } = setup(null);
        facade.applyInvitationPreset('nutrition');
        facade.updateDietologistPermission('shareWeight', true);
        expect(facade.dietologistPermissions()).toMatchObject({ shareWeight: true, shareWaist: false });
        facade.applyInvitationPreset('all');
        expect(facade.dietologistPermissions()).toEqual(DEFAULT_DIETOLOGIST_PERMISSIONS);
        expect(invite).not.toHaveBeenCalled();
        expect(updatePermissions).not.toHaveBeenCalled();
    });

    it.each(['Pending', 'Accepted'])('ignores presets for a %s relationship', status => {
        const { facade, invite, updatePermissions } = setup(status);
        facade.applyInvitationPreset('nutrition');
        expect(facade.dietologistPermissions()).toEqual(DEFAULT_DIETOLOGIST_PERMISSIONS);
        expect(invite).not.toHaveBeenCalled();
        expect(updatePermissions).not.toHaveBeenCalled();
    });
});

function setup(status: string | null): {
    facade: ProfileDietologistFacade;
    invite: ReturnType<typeof vi.fn>;
    updatePermissions: ReturnType<typeof vi.fn>;
} {
    const invite = vi.fn().mockReturnValue(NEVER);
    const updatePermissions = vi.fn();
    const dietologistRelationship = signal(status === null ? null : { status, permissions: DEFAULT_DIETOLOGIST_PERMISSIONS });
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            ProfileDietologistFacade,
            { provide: ProfileManageFacade, useValue: { dietologistRelationship } },
            { provide: DIETOLOGIST_RELATIONSHIP_ACTIONS, useValue: { invite, updatePermissions } },
            { provide: FdUiToastService, useValue: {} },
        ],
    });
    const facade = TestBed.inject(ProfileDietologistFacade);
    TestBed.tick();
    return { facade, invite, updatePermissions };
}
