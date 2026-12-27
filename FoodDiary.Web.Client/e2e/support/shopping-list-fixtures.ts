import { fixtureUuid } from './openapi-fixtures.mjs';

export function shoppingOverview(): object {
    const revisionLength = 64;
    const id = fixtureUuid('shopping-list-primary');
    const createdAt = '2026-04-19T00:00:00Z';
    const name = 'На неделю';
    const items = [
        { name: 'Помидоры черри', amount: 450, unit: 'G', category: 'Овощи и фрукты' },
        { name: 'Огурцы', amount: 3, unit: 'PCS', category: 'Овощи и фрукты' },
        { name: 'Молоко', amount: 1000, unit: 'ML', category: 'Молочные продукты', note: '3,2%' },
        { name: 'Сыр фета', amount: 200, unit: 'G', category: 'Молочные продукты' },
        { name: 'Овсяные хлопья', amount: 400, unit: 'G', category: 'Бакалея' },
        { name: 'Хлеб', isChecked: true },
    ].map((item, sortOrder) => ({
        shoppingListId: id,
        id: fixtureUuid(`shopping-list-product-${sortOrder}`),
        sortOrder,
        isChecked: false,
        sources: [],
        ...item,
    }));
    const summary = {
        id,
        createdAt,
        name,
        itemsCount: items.length,
        remainingCount: items.filter(item => !item.isChecked).length,
    };
    return {
        selectedList: { id, name, createdAt, revision: 'a'.repeat(revisionLength), items },
        lists: {
            items: [summary, { ...summary, id: fixtureUuid('shopping-list-secondary'), name: 'На дачу', itemsCount: 2, remainingCount: 2 }],
            hasMore: false,
            nextPage: null,
        },
    };
}
