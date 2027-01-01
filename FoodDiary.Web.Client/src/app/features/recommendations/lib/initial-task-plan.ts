import { map, type Observable, ReplaySubject, share } from 'rxjs';

import type { ClientTaskPlan, TaskWeek } from '../api/client-tasks.service';

// Each section consumes its part of the entry snapshot once. Later retries, week changes
// and pagination keep their own filters and never replay a previous task status.
export class InitialTaskPlan {
    private readonly consumed = new Set<keyof ClientTaskPlan>();
    private readonly response: Observable<ClientTaskPlan>;

    public constructor(
        private readonly week: TaskWeek,
        source: Observable<ClientTaskPlan>,
    ) {
        this.response = source.pipe(
            share({
                connector: () => new ReplaySubject<ClientTaskPlan>(1),
                resetOnComplete: false,
                resetOnError: false,
                resetOnRefCountZero: false,
            }),
        );
    }

    public take<K extends keyof ClientTaskPlan>(key: K, week?: TaskWeek): Observable<ClientTaskPlan[K]> | undefined {
        if (this.consumed.has(key)) {
            return undefined;
        }
        this.consumed.add(key);
        if (week !== undefined && (this.week.fromUtc !== week.fromUtc || this.week.toUtc !== week.toUtc)) {
            return undefined;
        }
        return this.response.pipe(map(plan => plan[key]));
    }
}
