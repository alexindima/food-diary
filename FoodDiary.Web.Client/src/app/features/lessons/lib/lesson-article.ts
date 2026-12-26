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

// Keep parsing in the template's inert document. The resulting strings still need Angular's [innerHTML] sanitization.
export function parseLessonArticle(document: Document, content: string): LessonArticle {
    const template = document.createElement('template');
    template.innerHTML = content;
    const nodes = Array.from(template.content.childNodes);
    const headingTag = nodes.some(node => headingTitle(node, 'H2') !== '') ? 'H2' : 'H3';
    const inertDocument = template.content.ownerDocument;
    const introduction = inertDocument.createElement('div');
    const blocks: Array<{ title: string; body: HTMLElement }> = [];
    let body = introduction;

    for (const node of nodes) {
        const title = headingTitle(node, headingTag);
        if (title !== '') {
            body = inertDocument.createElement('div');
            blocks.push({ title, body });
        } else {
            body.appendChild(node);
        }
    }

    let takeaway: string | null = null;
    const sections: LessonArticleSection[] = [];
    for (const block of blocks) {
        const label = block.title.toLowerCase();
        const html = block.body.innerHTML.trim();
        if (takeaway === null && TAKEAWAY_HEADINGS.has(label) && block.body.textContent.trim() !== '') {
            takeaway = html;
        } else {
            sections.push({ title: block.title, html, kind: sectionKind(label) });
        }
    }
    return { introduction: introduction.innerHTML.trim(), takeaway, sections };
}

function headingTitle(node: Node, tag: 'H2' | 'H3'): string {
    return node.nodeName === tag ? (node.textContent ?? '').trim().replaceAll(/\s+/gu, ' ') : '';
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
