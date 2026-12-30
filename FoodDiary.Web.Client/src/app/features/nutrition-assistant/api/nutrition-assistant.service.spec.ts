import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { NutritionAssistantService } from './nutrition-assistant.service';

describe('Assistant consent lookup', () => {
    it.each([
        [{ enabled: true, consentAccepted: true }, 'granted'],
        [{ enabled: true, consentAccepted: false }, 'not-granted'],
        [{ enabled: true, consentAccepted: null }, 'unknown'],
        [{ enabled: true }, 'unknown'],
        [{ enabled: false }, 'disabled'],
    ] as const)('reads only availability for %j', async (response, expected) => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        const http = TestBed.inject(HttpTestingController);
        const status = firstValueFrom(TestBed.inject(NutritionAssistantService).readConsent());
        http.expectOne({ method: 'GET', url: `${environment.apiUrls.nutritionAssistant}/availability` }).flush(response);
        await expect(status).resolves.toBe(expected);
        http.verify();
    });
});
