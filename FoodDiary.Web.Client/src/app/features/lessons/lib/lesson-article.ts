import { type DefaultTreeAdapterTypes, parseFragment, serializeOuter } from 'parse5';

type ArticleNode = DefaultTreeAdapterTypes.ChildNode;

export type LessonArticleSection = {
    title: string;
    html: string;
    kind: 'body' | 'example' | 'sources';
};

export type LessonArticle = {
    introduction: string;
    takeaway: string | null;
    sections: readonly LessonArticleSection[];
};

const TAKEAWAY_HEADINGS = new Set(['главное', 'key takeaway', 'key takeaways']);
const EXAMPLE_HEADINGS = new Set([
    'практический пример',
    'практический подход',
    'a practical example',
    'a practical approach',
    'practical example',
    'practical approach',
]);

// Parse without a live DOM. The view still sanitizes each serialized fragment through Angular's [innerHTML].
export function parseLessonArticle(content: string): LessonArticle {
    const nodes = parseFragment(content).childNodes;
    const headingTag = nodes.some(node => headingTitle(node, 'h2') !== '') ? 'h2' : 'h3';
    const introduction: ArticleNode[] = [];
    const blocks: Array<{ title: string; body: ArticleNode[] }> = [];
    let body = introduction;

    for (const node of nodes) {
        const title = headingTitle(node, headingTag);
        if (title !== '') {
            body = [];
            blocks.push({ title, body });
        } else {
            body.push(node);
        }
    }

    let takeaway: string | null = null;
    const sections: LessonArticleSection[] = [];
    for (const block of blocks) {
        const label = block.title.toLowerCase();
        const html = serializeBody(block.body);
        if (takeaway === null && TAKEAWAY_HEADINGS.has(label) && bodyText(block.body).trim() !== '') {
            takeaway = html;
        } else {
            sections.push({ title: block.title, html, kind: sectionKind(label) });
        }
    }
    return { introduction: serializeBody(introduction), takeaway, sections };
}

function serializeBody(nodes: ArticleNode[]): string {
    return nodes
        .map(node => serializeOuter(node))
        .join('')
        .trim();
}

function bodyText(nodes: ArticleNode[]): string {
    const parts: string[] = [];
    const pending = [...nodes].reverse();
    while (pending.length > 0) {
        const node = pending.pop();
        if (node !== undefined && 'value' in node) {
            parts.push(node.value);
        } else if (node !== undefined && 'childNodes' in node) {
            for (const child of [...node.childNodes].reverse()) {
                pending.push(child);
            }
        }
    }
    return parts.join('');
}

function headingTitle(node: ArticleNode, tag: 'h2' | 'h3'): string {
    return 'tagName' in node && node.tagName === tag ? bodyText(node.childNodes).trim().replaceAll(/\s+/gu, ' ') : '';
}

function sectionKind(label: string): LessonArticleSection['kind'] {
    if (label === 'источники' || label === 'sources') {
        return 'sources';
    }
    if (EXAMPLE_HEADINGS.has(label) || /^(?:примеры?|(?:an )?examples?)(?:$| |:)/u.test(label)) {
        return 'example';
    }
    return 'body';
}
