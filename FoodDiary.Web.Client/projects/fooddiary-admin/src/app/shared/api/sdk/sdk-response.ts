import { sdkPage } from 'fd-api/sdk-response';

export {
    type DefinedSdkFields,
    type NullableSdkFields,
    type RequiredSdkFields,
    requireSdkFields,
    sdkDefinedFields,
    sdkEnum,
    sdkInstant,
    sdkMaybe,
    sdkNullableFields,
    sdkOptional,
    sdkPage,
} from 'fd-api/sdk-response';

export function sdkItemsPage<T, U>(
    response: { data?: T[] | null; page?: number; limit?: number; totalPages?: number; totalItems?: number },
    mapper: (value: T) => U,
): { items: U[]; page: number; limit: number; totalPages: number; totalItems: number } {
    const { data, ...pagination } = sdkPage(response, mapper);
    return { ...pagination, items: data };
}
