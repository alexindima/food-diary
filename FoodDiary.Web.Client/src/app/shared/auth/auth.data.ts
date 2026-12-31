import type { UserId } from '../models/semantics/entity-id';
import type { User } from '../models/user.data';

export type AuthMode = 'login' | 'register';
export type LoginRequestInput = Omit<LoginRequest, 'rememberMe'> & { rememberMe?: boolean };
export type EmailCodeLogin = {
    readonly email: string;
    readonly code: string;
    readonly rememberMe: boolean;
    readonly existingAccountOnly?: boolean;
    readonly expectedUserId?: UserId;
};

export class LoginRequest {
    public email: string;
    public password: string;
    public rememberMe: boolean;
    public expectedUserId?: UserId;

    public constructor(formValue: LoginRequestInput) {
        this.email = formValue.email;
        this.password = formValue.password;
        this.rememberMe = formValue.rememberMe ?? false;
        this.expectedUserId = formValue.expectedUserId;
    }
}

export class RegisterRequest {
    public email: string;
    public password: string;
    public language?: string;
    public clientOrigin?: string;

    public constructor(formValue: RegisterRequest) {
        this.email = formValue.email;
        this.password = formValue.password;
        this.language = formValue.language;
        this.clientOrigin = formValue.clientOrigin;
    }
}

export class RestoreAccountRequest {
    public email: string;
    public password: string;

    public constructor(formValue: RestoreAccountRequest) {
        this.email = formValue.email;
        this.password = formValue.password;
    }
}

export class PasswordResetRequest {
    public email: string;
    public clientOrigin?: string;

    public constructor(formValue: PasswordResetRequest) {
        this.email = formValue.email;
        this.clientOrigin = formValue.clientOrigin;
    }
}

export class ConfirmPasswordResetRequest {
    public userId: string;
    public token: string;
    public newPassword: string;

    public constructor(formValue: ConfirmPasswordResetRequest) {
        this.userId = formValue.userId;
        this.token = formValue.token;
        this.newPassword = formValue.newPassword;
    }
}

export type TelegramAuthRequest = {
    initData: string;
};

export type AuthResponse = {
    accessToken?: string;
    user: User;
    roles?: readonly string[];
    sessionId?: string | null;
    impersonationContext?: string | null;
    impersonationReason?: string | null;
    rememberMe?: boolean;
};

export type TelegramDisconnectConfirmation =
    { password: string; googleCredential?: never } | { googleCredential: string; password?: never };
