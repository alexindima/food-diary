import type { LocalizedTourConfig } from '../../../../shared/tours/localized-tour-definition.service';

export const GAMIFICATION_TOUR: LocalizedTourConfig = {
    id: 'gamification',
    translationRoot: 'GAMIFICATION.TOUR',
    steps: [
        {
            id: 'stats',
            target: 'gamification-stats',
            titleKey: 'STATS_TITLE',
            descriptionKey: 'STATS_DESCRIPTION',
            placement: 'bottom',
        },
        {
            id: 'reward',
            target: 'gamification-next-reward',
            titleKey: 'REWARD_TITLE',
            descriptionKey: 'REWARD_DESCRIPTION',
            placement: 'bottom',
        },
        {
            id: 'badges',
            target: 'gamification-badges',
            titleKey: 'BADGES_TITLE',
            descriptionKey: 'BADGES_DESCRIPTION',
            placement: 'left',
        },
        {
            id: 'help',
            target: 'gamification-tour-help',
            titleKey: 'HELP_TITLE',
            descriptionKey: 'HELP_DESCRIPTION',
            placement: 'left',
        },
    ],
};
