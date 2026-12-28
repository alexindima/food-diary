import type { Signal } from '@angular/core';

import type { UserPrivacyState } from '../api/user.service';

export type WeeklyInvitation = {
    owner: string;
    currentOwner: Signal<string | null>;
    trial: boolean;
    privacy: UserPrivacyState;
};
