import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import type { PasskeyOptions, PasskeyProof } from '../auth/passkey.data';
import type { Passkey } from '../models/passkey.model';
import { optionalUtcInstant, utcInstant } from '../models/semantics/date-value';
import { entityId } from '../models/semantics/entity-id';
import { AuthPasskeysSdk } from './sdk/generated/api/auth-passkeys.service';
import type { PasskeyHttpResponse } from './sdk/generated/model/passkey-http-response';
import { createSdkConnection, sdkRequestOptions } from './sdk/sdk-connection';
import { requireSdkFields } from './sdk/sdk-response';

@Service()
export class PasskeysService {
    private readonly http = inject(HttpClient);
    private readonly sdk = createSdkConnection(AuthPasskeysSdk, environment.apiUrls.auth, this.http);

    public list(): Observable<Passkey[]> {
        return this.sdk.client
            .getAuthPasskeys(
                { version: this.sdk.version },
                'body',
                false,
                sdkRequestOptions(undefined, new HttpContext().set(SKIP_GLOBAL_LOADING, true)),
            )
            .pipe(map(keys => keys.map(passkeyFromSdk)));
    }

    public beginRegistration(): Observable<PasskeyOptions> {
        return this.sdk.client
            .postAuthPasskeysRegisterOptions({ version: this.sdk.version })
            .pipe(map(options => requireSdkFields(options, ['state', 'optionsJson'])));
    }

    public register(proof: PasskeyProof, name: string): Observable<void> {
        return this.sdk.client.postAuthPasskeysRegisterVerify({
            version: this.sdk.version,
            passkeyRegistrationHttpRequest: { ...proof, name },
        });
    }

    public remove(id: Passkey['id']): Observable<void> {
        return this.sdk.client.deleteAuthPasskeysById({ version: this.sdk.version, id });
    }
}

function passkeyFromSdk(response: PasskeyHttpResponse): Passkey {
    const value = requireSdkFields(response, ['id', 'name', 'createdAtUtc']);
    return {
        id: entityId<'passkey'>(value.id),
        name: value.name,
        createdAtUtc: utcInstant(value.createdAtUtc),
        lastUsedAtUtc: optionalUtcInstant(value.lastUsedAtUtc ?? null),
    };
}
