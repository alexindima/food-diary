import { MeasurementUnit, type Product } from '../models/product.data';

const UNITS = new Set<string>(Object.values(MeasurementUnit));

export function isMeasurementUnit(value: string | null | undefined): value is MeasurementUnit {
    return value !== null && value !== undefined && UNITS.has(value);
}

export function hasBaseUnit(product: Product | null, unit: string): product is Product {
    return isMeasurementUnit(unit) && product?.baseUnit === unit;
}
