import type { DietologistPermissions, DietologistRelationship } from '../../../shared/models/dietologist.data';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from './user-manage.config';
import type { DietologistFormValues } from './user-manage.types';

export const DIETOLOGIST_INVITATION_PRESETS = {
    nutrition: {
        shareProfile: false,
        shareMeals: true,
        shareStatistics: true,
        shareWeight: false,
        shareWaist: false,
        shareGoals: false,
        shareHydration: false,
        shareFasting: false,
    },
    all: DEFAULT_DIETOLOGIST_PERMISSIONS,
} satisfies Record<string, DietologistPermissions>;

export type DietologistInvitationPreset = keyof typeof DIETOLOGIST_INVITATION_PRESETS;

export function mapDietologistRelationshipToForm(relationship: DietologistRelationship | null): DietologistFormValues {
    if (relationship !== null) {
        return {
            email: relationship.email ?? '',
            ...relationship.permissions,
        };
    }

    return {
        email: '',
        ...DEFAULT_DIETOLOGIST_PERMISSIONS,
    };
}

export function getDietologistPermissions(value: DietologistFormValues): DietologistPermissions {
    return {
        shareProfile: value.shareProfile,
        shareMeals: value.shareMeals,
        shareStatistics: value.shareStatistics,
        shareWeight: value.shareWeight,
        shareWaist: value.shareWaist,
        shareGoals: value.shareGoals,
        shareHydration: value.shareHydration,
        shareFasting: value.shareFasting,
    };
}
