import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import type { ClientTask } from '../../../shared/models/dietologist.data';
import { ClientTaskItemComponent, type ClientTaskMode } from './client-task-item';
@Component({
    selector: 'fd-client-task-list',
    imports: [TranslatePipe, FdUiCardComponent, ClientTaskItemComponent],
    templateUrl: './client-task-list.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTaskListComponent {
    public readonly tasks = input.required<readonly ClientTask[]>();
    public readonly pendingIds = input.required<ReadonlySet<string>>();
    public readonly mode = input.required<ClientTaskMode>();
    public readonly actionRequested = output<ClientTask>();
    public readonly mealRequested = output<ClientTask>();
}
