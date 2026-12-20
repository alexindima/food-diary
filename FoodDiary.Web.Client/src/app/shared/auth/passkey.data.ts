import type { UserId } from '../models/semantics/entity-id';

export type PasskeyOptions = {
    readonly state: string;
    readonly optionsJson: string;
};

export type PasskeyProof = {
    readonly state: string;
    readonly credentialJson: string;
};

export type PasskeyLogin = {
    readonly rememberMe: boolean;
    readonly expectedUserId?: UserId;
} & PasskeyProof;
