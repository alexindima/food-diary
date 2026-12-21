import type { UserId } from '../models/semantics/entity-id';

export type GoogleLoginRequest = {
    credential: string;
    authorizationCode?: boolean;
    rememberMe?: boolean;
    expectedUserId?: UserId;
};
