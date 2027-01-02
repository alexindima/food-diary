export const cardDensities = ['default', 'relaxed', 'compact', 'profile', 'flush'];
export const cardLayouts = ['fill', 'stack', 'frame'];
export const cardModifiers = new Set([
    ...cardDensities.map(value => `fd-ui-card--density-${value}`),
    ...cardLayouts.map(value => `fd-ui-card--layout-${value}`),
]);

// A single property can be a legitimate local adjustment. Match the complete
// pair on one card or CSS rule, never across descendants or breakpoints.
const zero = /^(?:0|0\.0+)(?:px|rem|em|%)?$/i;
const presets = [
    {
        setting: 'density="flush"',
        properties: ['--fd-space-card-profile-padding', '--fd-space-card-profile-padding-mobile'],
        value: zero,
    },
    {
        setting: 'layout="stack"',
        properties: ['--fd-card-height', '--fd-card-content-height'],
        value: /^auto$/i,
    },
];

export function copiedCardPresets(styles) {
    return presets.filter(({ properties, value }) => properties.every(property => value.test(styles.get(property))));
}
