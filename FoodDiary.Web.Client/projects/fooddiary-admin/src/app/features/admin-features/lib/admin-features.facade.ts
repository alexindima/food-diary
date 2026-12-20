import { inject, Injectable } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, tap } from 'rxjs';

import { AdminFeaturesService } from '../api/admin-features.service';
import type { AdminFeature, FeatureMode } from '../models/admin-feature';

@Injectable()
export class AdminFeaturesFacade {
    private readonly service = inject(AdminFeaturesService);
    private readonly features = rxResource({ stream: () => this.service.getFeatures(), defaultValue: [] });

    public readonly items = this.features.asReadonly();

    public reload(): void {
        this.features.reload();
    }

    public setMode(key: string, mode: FeatureMode): Observable<AdminFeature> {
        return this.service.setMode(key, mode).pipe(
            tap(saved => {
                this.features.update(items => items.map(item => (item.key === key ? saved : item)));
            }),
        );
    }
}
