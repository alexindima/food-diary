import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiProgressRingComponent } from 'fd-ui-kit/progress-ring/fd-ui-progress-ring';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import type { ProfileCompleteness, ProfileCompletionTarget } from '../../../../../shared/lib/profile-completeness';

@Component({
    selector: 'fd-profile-completion',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiProgressRingComponent,
        SkeletonComponent,
    ],
    templateUrl: './profile-completion.html',
    styleUrl: './profile-completion.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileCompletionComponent {
    public readonly completion = input.required<ProfileCompleteness | null>();
    public readonly weightLoading = input(false);
    public readonly hasWeightLoadError = input(false);
    public readonly weightRetry = output();
    public readonly complete = output<ProfileCompletionTarget>();

    protected readonly cardLoading = computed(() => {
        const ready = this.completion() !== null;
        return fdUiCardLoading(this.weightLoading() || (!ready && !this.hasWeightLoadError()), ready);
    });

    protected readonly editStep = computed(() => {
        const step = this.completion()?.nextStep;
        return step?.target === 'weight' ? undefined : step;
    });

    protected readonly heading = computed(() => {
        const progress = this.completion();
        if (progress?.nextStep === undefined) {
            return 'USER_MANAGE.COVER.COMPLETE';
        }
        return progress.steps.length - progress.completed === 1 ? 'USER_MANAGE.COVER.LAST_STEP' : 'USER_MANAGE.COVER.PROMPT';
    });
}
