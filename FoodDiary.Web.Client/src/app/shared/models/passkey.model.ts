import type { UtcInstant } from './semantics/date-value';
import type { EntityId } from './semantics/entity-id';

export type Passkey = {
    readonly id: EntityId<'passkey'>;
    readonly name: string;
    readonly createdAtUtc: UtcInstant;
    readonly lastUsedAtUtc: UtcInstant | null;
};
