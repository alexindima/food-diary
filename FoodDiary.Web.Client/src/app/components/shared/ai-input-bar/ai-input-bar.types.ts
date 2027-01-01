export type AiRecognitionSource = 'Text' | 'Voice' | 'Photo';
export type AiInputBarMode = 'create' | 'emit';

export type AiMealClock = { zone: string; original: Date };

export type AiInputBarMealDetails = {
    mealType?: string | null;
    profileClock?: AiMealClock;
    date: string;
    time: string;
    comment?: string | null;
    preMealSatietyLevel?: number | null;
    postMealSatietyLevel?: number | null;
};

export type AiInputBarResultItem = {
    nameEn: string;
    nameLocal?: string | null;
    amount: number;
    unit: string;
    calories: number;
    proteins: number;
    fats: number;
    carbs: number;
    fiber: number;
    alcohol: number;
    confidence?: number | null;
    resolution?: string | null;
};

export type AiInputBarResult = {
    operationId?: string;
    profileClock?: AiInputBarMealDetails['profileClock'];
    source: AiRecognitionSource;
    mealType?: string | null;
    imageAssetId?: string | null;
    imageUrl?: string | null;
    recognizedAtUtc: string;
    notes?: string | null;
    date?: string;
    time?: string;
    comment?: string | null;
    preMealSatietyLevel?: number | null;
    postMealSatietyLevel?: number | null;
    items: AiInputBarResultItem[];
};
