import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent, FdUiInputComponent } from 'fd-ui-kit';

import { SubscriptionPlanService } from '../../../shared/auth/subscription-plan.service';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { AssistantComposerComponent } from './assistant-composer';
import { AssistantExperimentComponent } from './assistant-experiment';
import { AssistantSuggestionsComponent } from './assistant-suggestions';

@Component({
    selector: 'fd-assistant-chat',
    imports: [
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        AssistantComposerComponent,
        AssistantExperimentComponent,
        AssistantSuggestionsComponent,
    ],
    templateUrl: './assistant-chat.html',
    styleUrl: './assistant-chat.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantChatComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    protected readonly trial = inject(SubscriptionPlanService).isTrial;
    private readonly language = injectCurrentLanguage();
    private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
    protected readonly model = signal({ query: '' });
    protected readonly fields = form(this.model);
    protected readonly searching = signal(false);
    protected readonly experimentOpen = signal(false);
    protected readonly messages = computed(() => this.vm.state()?.messages ?? []);
    protected readonly latest = computed(() => this.messages().at(-1));
    protected readonly showActions = computed(() => !this.searching() && !this.vm.busy() && this.latest()?.role === 'assistant');
    protected readonly reset = computed(() => {
        const value = this.vm.state()?.resetsAtUtc;
        return value !== undefined
            ? new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
                  new Date(value),
              )
            : '';
    });
    protected readonly visible = computed(() => {
        const query = this.searching() ? this.model().query.trim().toLocaleLowerCase(this.language()) : '';
        const format = new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return this.messages()
            .filter(item => query.length === 0 || item.text.toLocaleLowerCase(this.language()).includes(query))
            .map(item => ({ ...item, sent: format.format(new Date(item.createdAtUtc)) }));
    });

    public constructor() {
        afterRenderEffect(() => {
            if (this.searching() || this.latest() === undefined) {
                return;
            }
            this.vm.sending();
            const log = this.log().nativeElement;
            untracked(() => {
                log.scrollTop = log.scrollHeight;
            });
        });
    }
}
