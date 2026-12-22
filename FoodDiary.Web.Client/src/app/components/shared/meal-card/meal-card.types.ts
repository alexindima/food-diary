import type { QualityGrade } from '../../../shared/models/quality-grade.data';

export type MealCardItem = {
    unknownNutrients?: string[] | null;
    id: string;
    date: string | Date;
    mealType?: string | null;
    comment?: string | null;
    imageUrl?: string | null;
    totalCalories: number;
    totalProteins: number;
    totalFats: number;
    totalCarbs: number;
    totalFiber: number;
    totalAlcohol: number;
    qualityScore?: number | null;
    qualityGrade?: QualityGrade | null;
    isFavorite?: boolean;
    favoriteMealId?: string | null;
    items?: Array<{
        product?: { imageUrl?: string | null; name?: string | null } | null;
        recipe?: { imageUrl?: string | null; name?: string | null } | null;
    } | null> | null;
    aiSessions?: Array<{
        imageUrl?: string | null;
        notes?: string | null;
        items?: Array<{ nameEn?: string; nameLocal?: string | null; resolution?: string | null }> | null;
    } | null> | null;
};
