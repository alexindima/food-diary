import type { CycleProfileId } from '../../../shared/models/semantics/entity-id';

export type CyclePrivacy = {
    id: CycleProfileId;
    nutritionInsightsConsentGranted: boolean;
    fertilitySignalsConsentGranted: boolean;
};
