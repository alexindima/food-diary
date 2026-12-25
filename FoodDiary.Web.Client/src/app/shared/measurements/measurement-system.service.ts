import { computed, Service, signal } from '@angular/core';

import type { MeasurementSystem } from '../models/user.data';

export type { MeasurementSystem } from '../models/user.data';

const POUNDS_PER_KILOGRAM = 2.2046226218;
const CENTIMETERS_PER_INCH = 2.54;
const INCHES_PER_FOOT = 12;
const DECIMAL_BASE = 10;

export type ImperialHeight = {
    feet: number;
    inches: number;
};

@Service()
export class MeasurementSystemService {
    private readonly systemState = signal<MeasurementSystem>('metric');

    public readonly system = this.systemState.asReadonly();
    public readonly weightUnitKey = computed(() => (this.system() === 'imperial' ? 'GENERAL.UNITS.LB' : 'GENERAL.UNITS.KG'));
    public readonly lengthUnitKey = computed(() => (this.system() === 'imperial' ? 'GENERAL.UNITS.IN' : 'GENERAL.UNITS.CM'));

    public setSystem(system: MeasurementSystem): void {
        this.systemState.set(system);
    }

    public displayWeight(weightKg: number, fractionDigits = 1): number {
        return this.system() === 'imperial' ? kilogramsToPounds(weightKg, fractionDigits) : round(weightKg, fractionDigits);
    }

    public canonicalWeight(displayWeight: number): number {
        return this.system() === 'imperial' ? poundsToKilograms(displayWeight) : displayWeight;
    }

    public displayLength(lengthCm: number, fractionDigits = 1): number {
        return this.system() === 'imperial' ? centimetersToInches(lengthCm, fractionDigits) : round(lengthCm, fractionDigits);
    }

    public canonicalLength(displayLength: number): number {
        return this.system() === 'imperial' ? inchesToCentimeters(displayLength) : displayLength;
    }

    public displayHeight(heightCm: number): ImperialHeight {
        return centimetersToImperialHeight(heightCm);
    }

    public canonicalHeight(feet: number, inches: number): number {
        return imperialHeightToCentimeters(feet, inches);
    }
}

export function kilogramsToPounds(weightKg: number, fractionDigits = 1): number {
    return round(weightKg * POUNDS_PER_KILOGRAM, fractionDigits);
}

export function poundsToKilograms(weightLb: number): number {
    return round(weightLb / POUNDS_PER_KILOGRAM, 2);
}

export function centimetersToInches(lengthCm: number, fractionDigits = 1): number {
    return round(lengthCm / CENTIMETERS_PER_INCH, fractionDigits);
}

export function inchesToCentimeters(lengthInches: number): number {
    return round(lengthInches * CENTIMETERS_PER_INCH, 2);
}

export function centimetersToImperialHeight(heightCm: number): ImperialHeight {
    const totalInches = round(heightCm / CENTIMETERS_PER_INCH, 1);
    return { feet: Math.floor(totalInches / INCHES_PER_FOOT), inches: round(totalInches % INCHES_PER_FOOT, 1) };
}

export function imperialHeightToCentimeters(feet: number, inches: number): number {
    return round((feet * INCHES_PER_FOOT + inches) * CENTIMETERS_PER_INCH, 1);
}

function round(value: number, fractionDigits: number): number {
    const factor = DECIMAL_BASE ** fractionDigits;
    return Math.round((value + Number.EPSILON) * factor) / factor;
}
