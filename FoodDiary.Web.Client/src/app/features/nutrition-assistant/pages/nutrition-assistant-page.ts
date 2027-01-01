import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../components/shared/skeleton/skeleton';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { AssistantChatComponent } from '../components/assistant-chat';
import { AssistantMemoryComponent } from '../components/assistant-memory';
import { AssistantSettingsComponent } from '../components/assistant-settings';
import { AssistantUnavailableComponent } from '../components/assistant-unavailable';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';

@Component({
    selector: 'fd-nutrition-assistant-page',
    imports: [
        PageSkeletonComponent,
        SkeletonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdPageContainerDirective,
        PageBodyComponent,
        PageHeaderComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        AssistantChatComponent,
        AssistantMemoryComponent,
        AssistantSettingsComponent,
        AssistantUnavailableComponent,
    ],
    templateUrl: './nutrition-assistant-page.html',
    styleUrl: './nutrition-assistant-page.scss',
    providers: [NutritionAssistantFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutritionAssistantPageComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    protected readonly cardLoading = computed(() =>
        fdUiCardLoading(
            this.vm.loading() || (!this.vm.accessDenied() && !this.vm.loadError() && this.vm.state() === null),
            this.vm.state() !== null,
        ),
    );
    protected readonly showNav = computed(() => {
        const state = this.vm.state();
        return (
            state?.enabled === true &&
            (state.settings.accepted || state.memories.length > 0 || state.messages.length > 0 || state.experiment !== null)
        );
    });
    protected readonly page = computed(() => {
        const state = this.vm.state();
        if (state === null) {
            return 'unavailable';
        }
        if (!state.enabled) {
            return 'unavailable';
        }
        if (this.vm.panel() === 'memory' && this.showNav()) {
            return 'memory';
        }
        return this.vm.panel() === 'settings' || !this.vm.canChat() ? 'settings' : 'chat';
    });
}
