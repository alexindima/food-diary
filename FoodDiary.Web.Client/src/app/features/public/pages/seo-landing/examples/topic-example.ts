import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { AccessExampleComponent } from './access-example';
import { DayActions } from './day-actions';
import { DayExampleComponent } from './day-example';
import { HistoryExampleComponent } from './history-example';
import { PortionExampleComponent } from './portion-example';
import { WindowExampleComponent } from './window-example';

type ExampleKind = 'history' | 'window' | 'access' | 'portion' | 'day';
const examples: Readonly<Record<string, ExampleKind>> = {
    FOOD_LOG_PAGE: 'history',
    WEIGHT_LOSS_APP_PAGE: 'history',
    WEIGHT_TRACKER_PAGE: 'history',
    BODY_PROGRESS_TRACKER_PAGE: 'history',
    INTERMITTENT_FASTING_PAGE: 'window',
    DIETOLOGIST_COLLABORATION_PAGE: 'access',
    MEAL_PREP_PLANNER_PAGE: 'portion',
    PROTEIN_TRACKER_PAGE: 'portion',
    MACRO_TRACKER_PAGE: 'portion',
    CALORIE_COUNTER_PAGE: 'portion',
};

@Component({
    selector: 'fd-topic-example',
    imports: [
        TranslatePipe,
        AccessExampleComponent,
        DayExampleComponent,
        HistoryExampleComponent,
        PortionExampleComponent,
        WindowExampleComponent,
    ],
    templateUrl: './topic-example.html',
    styleUrl: './topic-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopicExampleComponent {
    public readonly topic = input.required<string>();
    public readonly actions = input(new DayActions());
    protected readonly kind = computed(() => examples[this.topic()] ?? 'day');
}
