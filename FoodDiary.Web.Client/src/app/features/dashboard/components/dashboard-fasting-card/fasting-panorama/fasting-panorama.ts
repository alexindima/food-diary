import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { HOURS_PER_DAY, MINUTES_PER_HOUR } from '../../../../../shared/lib/time.constants';

const HALF_DAY = HOURS_PER_DAY / 2;
const SUNRISE = HALF_DAY / 2;
const DUSK_START = 3.5;
const DUSK_DURATION = 3;
const NIGHT_START = 7.1;
const NIGHT_DURATION = 2.4;
const TWILIGHT_DURATION = 0.7;

// Pigments of the illustration, ordered by daylight, eating-window daylight, twilight and night.
const LANDSCAPE = [
    ['--zenith', '#3f87bc', '#22787e', '#182952', '#101c42'],
    ['--sky', '#86cbe1', '#78c9b5', '#616fb2', '#40508d'],
    ['--horizon', '#ffdb9c', '#ffe3a1', '#ffb080', '#b391b5'],
    ['--peaks', '#9bb3c6', '#92b5a5', '#b08095', '#686399'],
    ['--ridge', '#668fab', '#509d95', '#694e87', '#3c487e'],
    ['--hills', '#416d96', '#29797c', '#343f7b', '#223563'],
    ['--shore', '#28537f', '#155867', '#1e3266', '#18264f'],
    ['--forest', '#14345c', '#103c4c', '#11244a', '#0c1938'],
    ['--lake', '#7ab9d5', '#73c3ba', '#846b9e', '#536497'],
    ['--glow', '#fff6bd', '#fff4a7', '#ffe3b2', '#fff3ce'],
    ['--mist', '#ffe9a5', '#ffdf8f', '#ffbd7b', '#f8bba2'],
    ['--shade', '#102f53', '#073740', '#132549', '#0c193b'],
] as const;

function clampUnit(value: number): number {
    return Math.min(1, Math.max(0, value));
}

function palette(hoursFromNoon: number, eating: boolean): Record<string, string> {
    const dusk = clampUnit((hoursFromNoon - DUSK_START) / DUSK_DURATION);
    const night = clampUnit((hoursFromNoon - NIGHT_START) / NIGHT_DURATION);
    const colors: Record<string, string> = {};
    for (const [layer, daylight, mealtime, twilight, midnight] of LANDSCAPE) {
        const day = eating ? mealtime : daylight;
        colors[layer] =
            night > 0
                ? `color-mix(in srgb, ${midnight} ${night * PERCENT_MULTIPLIER}%, ${twilight})`
                : `color-mix(in srgb, ${twilight} ${dusk * PERCENT_MULTIPLIER}%, ${day})`;
    }
    return colors;
}

@Component({
    selector: 'fd-fasting-panorama',
    templateUrl: './fasting-panorama.html',
    styleUrl: './fasting-panorama.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        'aria-hidden': 'true',
        '[style.--zenith]': "lighting()['--zenith']",
        '[style.--sky]': "lighting()['--sky']",
        '[style.--horizon]': "lighting()['--horizon']",
        '[style.--peaks]': "lighting()['--peaks']",
        '[style.--ridge]': "lighting()['--ridge']",
        '[style.--hills]': "lighting()['--hills']",
        '[style.--shore]': "lighting()['--shore']",
        '[style.--forest]': "lighting()['--forest']",
        '[style.--lake]': "lighting()['--lake']",
        '[style.--glow]': "lighting()['--glow']",
        '[style.--mist]': "lighting()['--mist']",
        '[style.--shade]': "lighting()['--shade']",
        '[style.--arc]': "lighting()['--arc']",
        '[style.--height]': "lighting()['--height']",
        '[style.--sun]': "lighting()['--sun']",
        '[style.--stars]': "lighting()['--stars']",
        '[style.--birds]': "lighting()['--birds']",
    },
})
export class FastingPanoramaComponent {
    public readonly minuteOfDay = input.required<number>();
    public readonly eating = input(false);

    protected readonly sparks = [
        { x: 314, y: 52 },
        { x: 390, y: 85 },
        { x: 482, y: 28 },
        { x: 541, y: 67 },
        { x: 633, y: 21 },
        { x: 707, y: 83 },
    ];

    protected readonly pines = [
        'translate(646 206) scale(.09)',
        'translate(652 206) scale(.12)',
        'translate(659 205) scale(.08)',
        'translate(664 204) scale(.21)',
        'translate(669 203) scale(.13)',
        'translate(678 201) scale(.17)',
        'translate(686 200) scale(.26)',
        'translate(691 199) scale(.19)',
        'translate(698 199) scale(.3)',
        'translate(707 198) scale(.17)',
        'translate(711 197) scale(.36)',
        'translate(718 196) scale(.39)',
        'translate(723 195) scale(.31)',
        'translate(731 194) scale(.34)',
        'translate(734 193) scale(.44)',
        'translate(743 192) scale(.38)',
        'translate(748 191) scale(.48)',
        'translate(756 190) scale(.29)',
        'translate(761 188) scale(.4)',
        'translate(778 244) scale(1.53)',
        'translate(739 241) scale(.91)',
        'translate(702 239) scale(.61)',
        'translate(797 226) scale(.9)',
    ];

    protected readonly lighting = computed<Record<string, string | number>>(() => {
        const hour = this.minuteOfDay() / MINUTES_PER_HOUR;
        const distance = Math.abs(hour - HALF_DAY);
        const arc = ((hour + SUNRISE) % HALF_DAY) / HALF_DAY;
        return {
            ...palette(distance, this.eating()),
            '--arc': arc,
            '--height': Math.sin(Math.PI * arc),
            '--sun': distance < SUNRISE ? 1 : 0,
            '--stars': clampUnit((distance - SUNRISE) / TWILIGHT_DURATION),
            '--birds': clampUnit((SUNRISE - distance) / TWILIGHT_DURATION),
        };
    });
}
