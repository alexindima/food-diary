export const FEATURE_MODES = ['Off', 'Testers', 'Everyone'] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];

export type AdminFeature = {
    key: string;
    nameEn: string;
    nameRu: string;
    descriptionEn: string;
    descriptionRu: string;
    mode: FeatureMode;
    readyForRemoval: boolean;
};
