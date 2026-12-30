import {
    DEFAULT_DIETOLOGIST_PERMISSIONS,
    DIETOLOGIST_INVITATION_PRESETS,
    type DietologistPermissions,
    type DietologistRelationship,
} from '../../../shared/models/dietologist.data';
import type { DietologistFormValues } from './user-manage.types';

export { DIETOLOGIST_INVITATION_PRESETS };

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
