export const premiumFeatures = [
    { id: 'MEAL', icon: 'photo_camera', path: '/meals/add' },
    { id: 'WEEK', icon: 'insights', path: '/weekly-check-in' },
    { id: 'RECIPE', icon: 'menu_book', path: '/recipes/add?mode=import' },
] as const;
export type PremiumFeature = (typeof premiumFeatures)[number];
export type PremiumPreviewData = {
    feature: PremiumFeature | null;
    weeklyAnalysisAvailable: boolean;
    access: boolean;
    canTry: boolean;
    hasPlans: boolean;
};
export type PremiumPreviewResult = 'trial' | 'plans' | PremiumFeature;
