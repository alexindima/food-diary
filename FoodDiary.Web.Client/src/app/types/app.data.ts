export type AppConfig = {
    apiUrls: AppConfigApiUrls;
    paddleClientToken?: string;
    googleClientId?: string;
    telegramBotUsername?: string;
    buildVersion?: string;
    developmentBuild?: {
        revision: string | null;
        sourceFingerprint: string;
        capturedAtUtc: string;
        fingerprintBasis: string;
    };
    adminAppUrl?: string;
    supportEmail?: string;
    siteUrls?: AppConfigSiteUrls;
    enableGlobalErrorHandler?: boolean;
    enableClientObservability?: boolean;
    enableMarketingAttribution?: boolean;
};

export type AppConfigSiteUrls = {
    en: string;
    ru: string;
};

export type AppConfigApiUrls = {
    auth: string;
    features: string;
    billing: string;
    products: string;
    meals: string;
    statistics: string;
    users: string;
    recipes: string;
    logs: string;
    marketing: string;
    weights: string;
    waists: string;
    cycles: string;
    dashboard: string;
    images: string;
    hydration: string;
    goals: string;
    ai: string;
    shoppingLists: string;
    dietologist: string;
    recommendations: string;
    clientTasks: string;
    fasting: string;
    favoriteMeals: string;
    favoriteProducts: string;
    favoriteRecipes: string;
    gamification: string;
    weeklyCheckIn: string;
    nutritionAssistant: string;
    weeklyGoals: string;
    tdee: string;
    mealPlans: string;
    exercises: string;
    lessons: string;
    usda: string;
    wearables: string;
    reports: string;
    openFoodFacts: string;
    export: string;
};
