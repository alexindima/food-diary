import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import { ClientTaskRowsComponent } from './client-task-rows';

@Component({
    selector: 'fd-client-tasks-preview',
    imports: [ClientTaskRowsComponent, FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './client-tasks-preview.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientTasksPreviewComponent {
    public readonly counts = input.required<{ open: number; done: number }>();
    public readonly tasks = input.required<ClientTask[]>();
    public readonly busy = input(false);
    public readonly taskSelected = output<ClientTask>();
    public readonly showAll = output();
    public readonly assignRequested = output();
    protected readonly total = computed(() => this.counts().open + this.counts().done);
}
