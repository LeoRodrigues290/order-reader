import { expect, test } from 'vitest';
import { samples } from '../../samples/orders.ts';
import { checkDraft } from '../../src/shared/order.ts';
import { changedFields, emptyDraft, withoutItem } from '../../src/shared/reading.ts';

const sample = (file: string) => structuredClone(samples.find((one) => one.file === file)!.expected);

test('a correct form becomes an order in cents', () => {
    const { order, problems } = checkDraft(sample('shipping-and-tax'));

    expect(problems).toEqual({});
    expect(order).toMatchObject({ order_number: 'WH-88120', shipping_cents: 4500, tax_cents: 28136, total_cents: 307136 });
    expect(order!.items[2]).toEqual({ sku: 'DOCK-PRO', description: 'Docking station', quantity: 2, unit_price_cents: 114900 });
});

test('a total that does not match the items is a problem', () => {
    expect(checkDraft(sample('wrong-total'))).toEqual({
        order: null,
        problems: { total: 'The items, shipping and tax add up to 450.00.' },
    });
});

test('each empty field has its own problem', () => {
    expect(Object.keys(checkDraft(emptyDraft()).problems).sort()).toEqual([
        'currency', 'customer_email', 'customer_name', 'items.0.quantity', 'items.0.sku', 'items.0.unit_price', 'order_date', 'order_number', 'total',
    ]);
});

test('cents are exact', () => {
    const draft = { ...sample('simple'), total: '3.45' };
    draft.items = [{ sku: 'A', description: '', quantity: '3', unit_price: '1.15' }];

    expect(checkDraft(draft).order?.items[0]?.unit_price_cents).toBe(115);
});

test('the changed fields include added and removed items', () => {
    const [before, after] = [sample('simple'), sample('simple')];
    after.total = '98.00';
    after.items.pop();

    expect(changedFields(before, after)).toEqual(['total', 'items.1.sku', 'items.1.description', 'items.1.quantity', 'items.1.unit_price']);
    expect(changedFields(before, before)).toEqual([]);
});

test('a removed item takes its data with it', () => {
    const record = { total: 1, 'items.0.sku': 2, 'items.1.sku': 3, 'items.2.sku': 4 };
    expect(withoutItem(record, 1)).toEqual({ total: 1, 'items.0.sku': 2, 'items.1.sku': 4 });
});
