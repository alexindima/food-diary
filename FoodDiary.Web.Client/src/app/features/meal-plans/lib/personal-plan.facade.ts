import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, Subject, takeUntil } from 'rxjs';

import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan } from '../models/meal-plan.data';
import type { PersonalPlanDraft, PersonalPlanPreview } from '../models/personal-plan';

@Injectable()
export class PersonalPlanFacade {
    private readonly service = inject(MealPlanService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly stale = new Subject<void>();
    private original: PersonalPlanDraft | null = null;
    public readonly preview = signal<PersonalPlanPreview | null>(null);
    public readonly saved = signal<MealPlan | null>(null);
    public readonly busy = signal(false);
    public readonly failed = signal(false);

    public constructor() {
        inject(SessionEventsService)
            .sessionEnded$.pipe(takeUntilDestroyed())
            .subscribe(() => {
                this.reset();
            });
    }

    public reset(): void {
        this.stale.next();
        this.preview.set(null);
        this.original = null;
        this.failed.set(false);
        this.saved.set(null);
    }

    public review(draft: PersonalPlanDraft): void {
        if (this.busy() || this.saved() !== null) {
            return;
        }
        this.reset();
        this.busy.set(true);
        this.service
            .previewPersonal(draft)
            .pipe(
                takeUntil(this.stale),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.busy.set(false);
                }),
            )
            .subscribe({
                next: result => {
                    this.original = draft;
                    this.preview.set(result);
                },
                error: () => {
                    this.failed.set(true);
                },
            });
    }

    public confirm(key: string): void {
        const current = this.preview();
        if (current === null || this.original === null || this.busy() || this.saved() !== null || key.trim() === '') {
            return;
        }
        this.busy.set(true);
        this.service
            .createPersonal(this.original, current.revision, key)
            .pipe(
                takeUntil(this.stale),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.busy.set(false);
                }),
            )
            .subscribe({
                next: plan => {
                    this.saved.set(plan);
                },
                error: () => {
                    this.preview.set(null);
                    this.original = null;
                    this.failed.set(true);
                },
            });
    }
}
