import { cardDensities, cardLayouts, cardModifiers, copiedCardPresets } from '../../utils/card-presets.js';
import { getTemplateAttributes, getTemplateLayoutNames } from '../../utils/template-attributes.js';

const host = 'fd-ui-card';
const slot = 'fdUiCardSlot';
const actions = 'fdUiCardActions';
const surface = 'fdUiCardSurface';
const loadingTemplates = new Set(['fdUiCardSkeleton', 'fdUiCardContent']);
const cardInputs = new Map([
    ['layout', cardLayouts],
    ['density', cardDensities],
    ['surface', ['default', 'widget']],
    ['loading', ['idle', 'initial', 'refreshing']],
    ['loadingFeedback', ['local', 'group']],
]);
const key = attribute => attribute.keySpan?.toString() ?? attribute.name;
const markerName = attribute => key(attribute).replace(/^attr\./, '');
const isSlot = attribute => [slot, actions].includes(markerName(attribute));
const isLoadingMarker = attribute => loadingTemplates.has(markerName(attribute));
const isLoadingInput = attribute => key(attribute) === 'loading';
const isTrivia = node => node.type === 'LetDeclaration' || (node.type === 'Text' && !node.value.trim());
// Angular repeats structural directive attributes on the wrapped element.
const attributesOf = node =>
    node.type === 'Template' && node.tagName !== 'ng-template'
        ? node.templateAttrs
        : [...getTemplateAttributes(node), ...(node.outputs ?? [])];
// ng-template attributes do not have ESLint locations on all parser versions.
const location = (context, attribute) =>
    attribute.loc ?? context.sourceCode.parserServices.convertNodeSourceSpanToLoc(attribute.sourceSpan);

// Angular projects a control-flow branch by its single root element. Alternatives
// in the same block cannot occupy the same slot at the same time.
function projectionGroup(node) {
    const parent = node.parent;
    if (parent.name === host) {
        return node;
    }
    if (!['IfBlockBranch', 'SwitchBlockCaseGroup'].includes(parent.type) || parent.parent.parent?.name !== host) {
        return null;
    }
    const singleRoot = parent.children.every(child => child === node || isTrivia(child));
    return singleRoot ? parent.parent : null;
}

function checkProjection(context, node, markers, projections) {
    const [marker, extra] = markers;
    const group = node.type === 'Element' && projectionGroup(node);
    if (!group) {
        context.report({ loc: location(context, marker), messageId: 'misplaced', data: { name: marker.name } });
        return;
    }
    if (extra) {
        context.report({ node: extra, messageId: 'multipleMarkers' });
        return;
    }
    if (key(marker) !== actions && (marker.type !== 'TextAttribute' || !['header', 'footer'].includes(marker.value))) {
        context.report({ node: marker, messageId: 'staticSlot' });
        return;
    }
    checkConflict(context, marker, group, projections);
}

function checkConflict(context, marker, group, projections) {
    const name = key(marker) === actions ? actions : marker.value;
    const card = group.parent;
    const used = projections.get(card) ?? new Map();
    const occupied = slotName => used.has(slotName) && used.get(slotName) !== group;
    const simpleHeader = () => occupied(actions) || getTemplateAttributes(card).some(input => ['title', 'meta'].includes(key(input)));
    if (name !== actions && occupied(name)) {
        context.report({ node: marker, messageId: 'duplicate', data: { name } });
    } else if ((name === 'header' && simpleHeader()) || (name === actions && occupied('header'))) {
        context.report({ node: marker, messageId: 'headerConflict' });
    }
    used.set(name, group);
    projections.set(card, used);
}

function checkLoadingMarker(context, node, marker) {
    const loc = location(context, marker);
    if (node.tagName !== 'ng-template' || node.parent.name !== host || !getTemplateAttributes(node.parent).some(isLoadingInput)) {
        context.report({ loc, messageId: 'loadingPlacement', data: { name: markerName(marker) } });
    } else if (!node.attributes.includes(marker) || marker.value !== '' || key(marker) !== markerName(marker)) {
        context.report({ loc, messageId: 'loadingMarker', data: { name: markerName(marker) } });
    }
}

function isPersistentChild(node) {
    const branches = node.type === 'IfBlock' ? node.branches : node.groups;
    if (node.type === 'IfBlock' || node.type === 'SwitchBlock') {
        return branches.every(branch => branch.children.every(isPersistentChild));
    }
    return isTrivia(node) || (node.type === 'Element' && getTemplateAttributes(node).some(isSlot));
}

function checkLoadingChildren(context, card, loading) {
    const seen = new Set();
    for (const child of card.children) {
        const markers = attributesOf(child).filter(isLoadingMarker);
        if (markers.length === 0 && !isPersistentChild(child)) {
            context.report({ node: child, messageId: 'eagerBody' });
        }
        for (const marker of markers) {
            const name = markerName(marker);
            if (seen.has(name)) {
                context.report({ loc: location(context, marker), messageId: 'duplicate', data: { name } });
            } else if (marker !== markers[0]) {
                context.report({ loc: location(context, marker), messageId: 'multipleMarkers' });
            }
            seen.add(name);
        }
    }
    if (seen.size !== loadingTemplates.size) {
        context.report({ node: loading, messageId: 'loadingPair' });
    }
}

function checkLoading(context, card) {
    const inputs = getTemplateAttributes(card);
    const loading = inputs.find(isLoadingInput);
    const busy = inputs.find(attribute => markerName(attribute) === 'aria-busy');
    if (busy) {
        context.report({ node: busy, messageId: 'busyConflict' });
    }
    if (!loading) {
        const feedback = inputs.find(attribute => key(attribute) === 'loadingFeedback');
        if (feedback) {
            context.report({ node: feedback, messageId: 'feedbackWithoutLoading' });
        }
        return;
    }
    checkLoadingChildren(context, card, loading);
}

// A dedicated skeleton component can be projected by its owner. The dashboard
// has its own contract for a configurable group of independently placed cards.
function checkPageSkeleton(context, node) {
    const file = context.filename.replaceAll('\\', '/');
    if (!file.includes('features/') || file.endsWith('-skeleton.html') || file.endsWith('/dashboard/pages/dashboard.html')) {
        return;
    }
    for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.tagName === 'ng-template' && parent.attributes.some(attribute => key(attribute) === 'fdUiCardSkeleton')) {
            return;
        }
    }
    context.report({ node, messageId: 'manualSkeleton' });
}

function isSurfaceProperty(property) {
    return ['background', 'backgroundcolor', 'border', 'borderradius', 'boxshadow'].includes(
        property.trim().replaceAll('-', '').toLowerCase(),
    );
}

function styleEntries(attribute) {
    const [kind, name] = markerName(attribute).split('.');
    if (kind !== 'style' && kind !== 'ngStyle') {
        return [];
    }
    const value = attribute.value?.ast ?? attribute.value;
    if (!value) {
        return [];
    }
    if (name) {
        return [[name, value.value]];
    }
    if (value.type === 'LiteralMap') {
        return value.keys.map((item, index) => [item.key, value.values[index].value]);
    }
    const text = typeof value === 'string' ? value : value.value;
    return typeof text === 'string' ? text.split(';').map(entry => entry.split(':')) : [];
}

function checkCardStyles(context, attributes) {
    const styles = new Map();
    const sources = new Map();
    for (const attribute of attributes) {
        for (const [property, literal] of styleEntries(attribute)) {
            styles.set(property.trim(), typeof literal === 'string' ? literal.trim() : literal);
            sources.set(property.trim(), attribute);
        }
    }
    for (const { setting, properties } of copiedCardPresets(styles)) {
        context.report({ node: sources.get(properties[0]), messageId: 'cardPreset', data: { setting } });
    }
}

function checkCardClasses(context, attribute, classes) {
    if (classes.some(token => cardModifiers.has(token))) {
        context.report({ loc: location(context, attribute), messageId: 'cardClass' });
    }
    if (classes.some(token => /^fd-ui-card-surface(?:--|$)/.test(token))) {
        context.report({ loc: location(context, attribute), messageId: 'surfaceClass' });
    }
}

function checkSurfaceStyles(context, node, attributes) {
    const frame =
        node.name === host &&
        attributes.some(attribute => key(attribute) === 'layout' && (attribute.value?.ast?.value ?? attribute.value) === 'frame');
    const ownsSurface = node.name === host || attributes.some(attribute => key(attribute) === surface);
    for (const attribute of attributes) {
        const name = key(attribute);
        const classes = getTemplateLayoutNames(attribute, 'class');
        checkCardClasses(context, attribute, classes);
        if (frame && name === 'surface') {
            context.report({ loc: location(context, attribute), messageId: 'frameSurface' });
        }
        if (ownsSurface && (classes.includes('fd-ui-surface') || getTemplateLayoutNames(attribute, 'style').some(isSurfaceProperty))) {
            context.report({ loc: location(context, attribute), messageId: 'surfaceOverride' });
        }
    }
}

function checkSurfaces(context, node, attributes) {
    checkSurfaceStyles(context, node, attributes);
    let hasSurface = false;
    for (const attribute of attributes) {
        const name = key(attribute);
        if (name === surface || name === 'attr.fdUiCardSurface') {
            if (hasSurface || name !== surface || node.type !== 'Element' || node.name.includes('-')) {
                context.report({ loc: location(context, attribute), messageId: 'surfaceHost' });
            } else {
                checkValue(context, attribute, ['', 'default', 'widget']);
            }
            hasSurface = true;
        } else if (node.name === host && cardInputs.has(name)) {
            checkValue(context, attribute, cardInputs.get(name));
        }
    }
}

function invalidLiteral(value, choices) {
    if (typeof value === 'string') {
        return !choices.includes(value);
    }
    if (value?.type === 'ParenthesizedExpression') {
        return invalidLiteral(value.expression, choices);
    }
    if (value?.type === 'Conditional') {
        return invalidLiteral(value.trueExp, choices) || invalidLiteral(value.falseExp, choices);
    }
    return value?.type === 'LiteralPrimitive' && !choices.includes(value.value);
}

function checkValue(context, attribute, values) {
    if (invalidLiteral(attribute.value?.ast ?? attribute.value, values)) {
        context.report({
            node: attribute,
            messageId: 'invalidValue',
            data: { name: key(attribute), choices: values.filter(Boolean).join(', ') },
        });
    }
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'Keep card slots projectable and assign each card surface to one owner.' },
        schema: [],
        messages: {
            misplaced: 'Place `{{name}}` on a direct child of fd-ui-card or the only root of a conditional branch. Avoid ng-template.',
            multipleMarkers: 'Use only one card projection marker per child.',
            staticSlot: 'Use a static fdUiCardSlot="header" or fdUiCardSlot="footer".',
            duplicate: 'Provide only one "{{name}}" slot per card.',
            headerConflict: 'Choose a custom header slot or the simple title, meta and fdUiCardActions header.',
            surfaceClass: 'Apply fdUiCardSurface instead of assigning its implementation classes.',
            cardClass: 'Set layout or density on fd-ui-card instead of assigning its implementation classes.',
            cardPreset: 'Use {{setting}} on fd-ui-card instead of copying its layout properties.',
            surfaceOverride: 'Let the card own the surface. Keep decorative artwork in the feature stylesheet.',
            frameSurface: 'A loading frame has no surface. Apply fdUiCardSurface to the native card inside the frame.',
            surfaceHost: 'Use fdUiCardSurface once on a native element. On fd-ui-card use the surface input instead.',
            invalidValue: 'Choose a supported value for `{{name}}` ({{choices}}).',
            loadingPlacement: 'Place `{{name}}` on an ng-template directly inside fd-ui-card with a loading input.',
            loadingMarker: 'Use `{{name}}` as a static marker without a value or binding.',
            loadingPair: 'Provide one ng-template fdUiCardSkeleton and one ng-template fdUiCardContent for a loading card.',
            eagerBody: 'Move the card body into ng-template fdUiCardContent. Keep only header, footer and actions outside.',
            manualSkeleton: 'Place the page skeleton inside ng-template fdUiCardSkeleton on the loading card or group frame.',
            busyConflict: 'Let fd-ui-card manage aria-busy from its loading input.',
            feedbackWithoutLoading: 'Use loadingFeedback only on an fd-ui-card with a loading input.',
        },
    },
    create(context) {
        const projections = new WeakMap();
        function check(node) {
            const attributes = attributesOf(node);
            const markers = attributes.filter(isSlot);
            if (markers.length > 0) {
                checkProjection(context, node, markers, projections);
            }
            checkSurfaces(context, node, attributes);
            if (node.name === 'fd-page-skeleton') {
                checkPageSkeleton(context, node);
            }
            if (node.name === host) {
                checkCardStyles(context, attributes);
                checkLoading(context, node);
            }
            for (const marker of attributes.filter(isLoadingMarker)) {
                checkLoadingMarker(context, node, marker);
            }
        }
        return { Element: check, Template: check };
    },
};
