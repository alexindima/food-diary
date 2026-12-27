import { describe, expect, it } from 'vitest';

import { parseLessonArticle } from './lesson-article';

describe('parseLessonArticle', () => {
    it('ignores HTML comments inside the heading and empty takeaway content', () => {
        const article = parseLessonArticle('<h2>Salt <!-- title --><em>intake</em></h2>Text<h2>Key takeaway</h2><!-- draft -->');
        expect(article.takeaway).toBeNull();
        expect(article.sections[0]?.title).toBe('Salt intake');
    });
    it('separates the Russian takeaway and keeps lists, links and subheadings in their sections', () => {
        const content = [
            '<p>Введение с <em>пояснением</em>.</p>',
            '<h2>Источники <strong>белка</strong></h2><p>Выбор</p><h3>Растительные</h3><p>Фасоль</p>',
            '<h2>Практический пример</h2><p>Суп</p>',
            '<h2><strong>Главное</strong></h2><ul><li>Первое</li><li>Второе</li></ul>',
            '<h2>Источники</h2><ul><li><a href="https://example.org/">Ссылка</a></li></ul>',
        ].join('');

        expect(parseLessonArticle(content)).toEqual({
            introduction: '<p>Введение с <em>пояснением</em>.</p>',
            takeaway: '<ul><li>Первое</li><li>Второе</li></ul>',
            sections: [
                { title: 'Источники белка', html: '<p>Выбор</p><h3>Растительные</h3><p>Фасоль</p>', kind: 'body' },
                { title: 'Практический пример', html: '<p>Суп</p>', kind: 'example' },
                { title: 'Источники', html: '<ul><li><a href="https://example.org/">Ссылка</a></li></ul>', kind: 'sources' },
            ],
        });
    });

    it('recognizes the English lesson headings and keeps repeated titles in reading order', () => {
        const content = [
            '<h2>Food sources</h2><p>Beans</p>',
            '<h2>A practical example</h2><p>Soup</p>',
            '<h2>A practical example</h2><p>Salad</p>',
            '<h2>Key takeaway</h2><p>One</p><p><strong>Two</strong></p>',
            '<h2>Sources</h2><ul><li>Reference</li></ul>',
        ].join('');

        expect(parseLessonArticle(content)).toEqual({
            introduction: '',
            takeaway: '<p>One</p><p><strong>Two</strong></p>',
            sections: [
                { title: 'Food sources', html: '<p>Beans</p>', kind: 'body' },
                { title: 'A practical example', html: '<p>Soup</p>', kind: 'example' },
                { title: 'A practical example', html: '<p>Salad</p>', kind: 'example' },
                { title: 'Sources', html: '<ul><li>Reference</li></ul>', kind: 'sources' },
            ],
        });
    });

    it.each(['Практический подход', 'A practical approach', 'Пример адаптации', 'An example using fruit'])(
        'recognizes the example heading "%s"',
        title => {
            const article = parseLessonArticle(`<h2>${title}</h2><p>Text</p>`);
            expect(article.sections).toEqual([{ title, html: '<p>Text</p>', kind: 'example' }]);
        },
    );

    it('falls back to top-level h3 headings and preserves literal text, entities and nested markup', () => {
        const content =
            'First &amp; last<h3>Salt &amp; water</h3>&lt;water&gt;<aside><h3>Note</h3>Text</aside><h3> KEY&nbsp; Takeaways </h3>Done';
        expect(parseLessonArticle(content)).toEqual({
            introduction: 'First &amp; last',
            takeaway: 'Done',
            sections: [{ title: 'Salt & water', html: '&lt;water&gt;<aside><h3>Note</h3>Text</aside>', kind: 'body' }],
        });
    });

    it('promotes only the first meaningful takeaway and preserves additional sections', () => {
        const content = '<h2>Главное</h2><p><br></p><h2>Главное</h2><p>Первое</p><h2>Главное</h2><p>Второе</p>';
        expect(parseLessonArticle(content)).toEqual({
            introduction: '',
            takeaway: '<p>Первое</p>',
            sections: [
                { title: 'Главное', html: '<p><br></p>', kind: 'body' },
                { title: 'Главное', html: '<p>Второе</p>', kind: 'body' },
            ],
        });
    });

    it.each(['', 'Plain text', '<section><h2>Nested</h2><p>Text</p></section>', '<p>Intro</p><h2> </h2><p>Body</p>'])(
        'preserves unstructured content without inventing sections for "%s"',
        content => {
            expect(parseLessonArticle(content)).toEqual({ introduction: content, takeaway: null, sections: [] });
        },
    );
});
