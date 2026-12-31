import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { DietologistRecommendation } from '../../../../../shared/models/dietologist.data';
import { ClientMealLinkComponent } from './client-meal-link';

@Component({
    selector: 'fd-client-latest-reply',
    imports: [
        ClientMealLinkComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        SkeletonComponent,
        TranslatePipe,
        UserDateTimePipe,
    ],
    templateUrl: './client-latest-reply.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientLatestReplyComponent {
    public readonly reply = input<DietologistRecommendation | null>(null);
    public readonly recent = input<DietologistRecommendation>();
    public readonly busy = input(false);
    public readonly shareMeals = input(false);
    public readonly discussionSelected = output<string>();
    public readonly mealSelected = output<DietologistRecommendation>();
    protected readonly locale = injectCurrentLanguage();
}
