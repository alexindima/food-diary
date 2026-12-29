import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { AssistantChatComponent } from '../components/assistant-chat';
import { AssistantMemoryComponent } from '../components/assistant-memory';
import { AssistantSettingsComponent } from '../components/assistant-settings';
import { AssistantUnavailableComponent } from '../components/assistant-unavailable';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';

@Component({
    selector: 'fd-nutrition-assistant-page',
    imports: [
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
