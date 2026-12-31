export const NUTRITION_METRICS = ['calories', 'protein', 'fats', 'carbs', 'fiber'] as const;
export type NutritionMetric = (typeof NUTRITION_METRICS)[number];

export type NutritionSource = {
    id: string;
    name: string | null;
    value: number;
};
