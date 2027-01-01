import { getTemplateAttributes } from '../../utils/template-attributes.js';

const host = 'fd-ui-card';
const slot = 'fdUiCardSlot';
const actions = 'fdUiCardActions';
const surface = 'fdUiCardSurface';
const cardInputs = new Map([
    ['layout', ['fill', 'stack']],
    ['surface', ['default', 'widget']],
]);
const key = attribute => attribute.keySpan?.toString() ?? attribute.name;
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
    const singleRoot = parent.children.every(
        child => child === node || child.type === 'LetDeclaration' || (child.type === 'Text' && !child.value.trim()),
    );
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

function checkSurfaces(context, node, attributes) {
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

function checkValue(context, attribute, values) {
    const value = typeof attribute.value === 'string' ? attribute.value : attribute.value?.ast?.value;
    if (value !== undefined && !values.includes(value)) {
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
            surfaceHost: 'Use fdUiCardSurface once on a native element. On fd-ui-card use the surface input instead.',
            invalidValue: 'Choose a supported value for `{{name}}` ({{choices}}).',
        },
    },
    create(context) {
        const projections = new WeakMap();
        function check(node) {
            // Angular repeats structural directive attributes on the wrapped element.
            const attributes =
                node.type === 'Template' && node.tagName !== 'ng-template'
                    ? node.templateAttrs
                    : [...getTemplateAttributes(node), ...node.outputs];
            const markers = attributes.filter(attribute => [slot, actions].includes(key(attribute).replace(/^attr\./, '')));
            if (markers.length > 0) {
                checkProjection(context, node, markers, projections);
            }
            checkSurfaces(context, node, attributes);
        }
        return { Element: check, Template: check };
    },
};
