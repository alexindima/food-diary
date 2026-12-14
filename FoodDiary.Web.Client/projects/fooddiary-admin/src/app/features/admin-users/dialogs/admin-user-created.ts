import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { AdminUserCreation } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-user-created',
    imports: [TranslatePipe],
    templateUrl: './admin-user-created.html',
    styleUrl: './admin-user-created.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'status' },
})
export class AdminUserCreatedComponent {
    public readonly creation = input.required<AdminUserCreation>();
}
