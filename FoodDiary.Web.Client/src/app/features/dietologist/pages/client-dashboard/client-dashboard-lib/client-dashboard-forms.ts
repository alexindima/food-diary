export const RECOMMENDATION_MAX_LENGTH = 2000;
export const TASK_TITLE_MAX_LENGTH = 200;
export const TASK_DETAILS_MAX_LENGTH = 2000;
export type RecommendationFormModel = {
    text: string;
    templateName: string;
};

export type TaskFormModel = {
    title: string;
    details: string;
    dueDate: string;
};
