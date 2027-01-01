import { getTemplateAttributes, hasTemplateAttribute } from '../../utils/template-attributes.js';

const allowedPageContainerChildElements = new Set(['fd-page-header', 'fd-page-body']);
const containerClass = /^fd-(?:page-container|compact-cards|stack|gap-[\w-]+)$/;
const containerStyle = /^(?:display|flex|flex-direction|gap|row-gap|column-gap|width|max-width|min-height|margin|padding)(?:$|-)/;

// Inspect explicit names and literals only. A signal's value is not known at lint time.
function layoutNames(value, kind) {
    if (value?.type === 'Conditional') {
        return [...layoutNames(value.trueExp, kind), ...layoutNames(value.falseExp, kind)];
    }
    if (value?.type === 'LiteralMap') {
        return value.keys.map(item => item.key);
    }
    const text = typeof value === 'string' ? value : value?.value;
    if (typeof text !== 'string') {
        return [];
    }
    return kind === 'class' ? text.split(/\s+/) : text.split(';').map(item => item.split(':')[0].trim());
}

function checkContainerLayout(context, attribute) {
    const [kind, name] = attribute.keySpan
        .toString()
        .replace(/^attr\./, '')
        .split('.');
    if (kind !== 'class' && kind !== 'style') {
        return;
    }
    const names = name ? [name] : layoutNames(attribute.value?.ast ?? attribute.value, kind);
    const reserved =
        kind === 'class'
            ? names.find(item => containerClass.test(item))
            : names.find(item => containerStyle.test(item.replaceAll(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)));
    if (reserved) {
        context.report({
            node: attribute,
            messageId: kind === 'class' ? 'containerClass' : 'containerStyle',
            data: { name: reserved },
        });
    }
}

const blockChildrenSelectors = {
    IfBlock: node => node.branches.flatMap(branch => branch.children ?? []),
    DeferredBlock: node => [
        ...(node.children ?? []),
        ...(node.placeholder?.children ?? []),
        ...(node.loading?.children ?? []),
        ...(node.error?.children ?? []),
    ],
    ForLoopBlock: node => [...(node.children ?? []), ...(node.empty?.children ?? [])],
    SwitchBlock: node => (node.cases ?? []).flatMap(item => item.children ?? []),
    Template: node => node.children ?? [],
};

const getBlockChildren = node => blockChildrenSelectors[node.type]?.(node) ?? null;

const collectPageContainerChildren = nodes =>
    (nodes ?? []).flatMap(node => {
        if (node.type === 'Text' && node.value.trim().length === 0) {
            return [];
        }

        const blockChildren = getBlockChildren(node);

        if (blockChildren !== null) {
            return collectPageContainerChildren(blockChildren);
        }

        return [node];
    });

const isPageContainerElement = node => node.type === 'Element' && hasTemplateAttribute(node, 'fdPageContainer');

const createFdPageContainerStructureRule = context => ({
    Element(node) {
        if (!isPageContainerElement(node)) {
            return;
        }

        for (const attribute of getTemplateAttributes(node)) {
            checkContainerLayout(context, attribute);
        }
        const directChildren = collectPageContainerChildren(node.children);
        const directElements = directChildren.filter(child => child.type === 'Element');
        const hasPageHeader = directElements.some(child => child.name === 'fd-page-header');
        const hasPageBody = directElements.some(child => child.name === 'fd-page-body');

        if (!hasPageHeader) {
            context.report({
                node,
                messageId: 'missingPageHeader',
            });
        }

        if (!hasPageBody) {
            context.report({
                node,
                messageId: 'missingPageBody',
            });
        }

        for (const child of directChildren) {
            if (child.type === 'Element' && allowedPageContainerChildElements.has(child.name)) {
                continue;
            }

            context.report({
                node: child,
                messageId: 'unexpectedChild',
            });
        }
    },
});

export default {
    meta: {
        type: 'problem',
        docs: {
            description: 'Keep page layout and density on fdPageContainer with shared header and body children.',
        },
        messages: {
            containerClass: 'Remove `{{name}}` from the page root. `fdPageContainer` applies the shared layout and density.',
            containerStyle: 'Leave `{{name}}` to `fdPageContainer`. Apply custom layout inside `fd-page-body`.',
            missingPageBody: '`fdPageContainer` must include a direct `<fd-page-body>` child.',
            missingPageHeader: '`fdPageContainer` must include a direct `<fd-page-header>` child.',
            unexpectedChild: 'Only `<fd-page-header>` and `<fd-page-body>` may be direct children of `fdPageContainer`.',
        },
        schema: [],
    },
    create: createFdPageContainerStructureRule,
};
