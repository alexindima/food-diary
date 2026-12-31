import { inject, Injectable } from '@angular/core';

import { AuthService } from '../../../services/auth.service';
import { RecommendationReplies } from './recommendation-replies';

@Injectable()
export class RecommendationDraftsFacade extends RecommendationReplies {
    public constructor() {
        const auth = inject(AuthService);
        super(() => auth.getUserId());
    }
}
