/** What the service knows about a document. The server, the worker and the page use the same types. */

export const ORDER_FIELDS = ['order_number', 'order_date', 'currency', 'customer_name', 'customer_email', 'shipping', 'tax', 'total'] as const;
export const ITEM_FIELDS = ['sku', 'description', 'quantity', 'unit_price'] as const;

export type OrderField = (typeof ORDER_FIELDS)[number];
export type ItemField = (typeof ITEM_FIELDS)[number];

/** The text of a form. It can be incomplete or wrong. */
export type DraftItem = Record<ItemField, string>;
export type Draft = Record<OrderField, string> & { items: DraftItem[] };

/** From 0 to 1, from the top left corner of the page. */
export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface Word extends Box {
    text: string;
}

export interface Line {
    /** Counts from 1 in the whole document. */
    number: number;
    page: number;
    words: Word[];
}

export interface Page {
    number: number;
    /** Height divided by width. */
    ratio: number;
    lines: Line[];
}

/** The place in the PDF that a value came from. */
export interface Source {
    page: number;
    box: Box;
}

/** The key is a field like "total" or "items.0.sku". */
export type Sources = Record<string, Source>;

export interface Reading {
    draft: Draft;
    sources: Sources;
    /** Fields that the AI answered, but the code did not accept. */
    refused: Record<string, string>;
}

export function emptyItem(): DraftItem {
    return { sku: '', description: '', quantity: '', unit_price: '' };
}

export function emptyDraft(): Draft {
    return {
        order_number: '',
        order_date: '',
        currency: '',
        customer_name: '',
        customer_email: '',
        shipping: '',
        tax: '',
        total: '',
        items: [emptyItem()],
    };
}

export type DocumentStatus = 'reading' | 'review' | 'approved' | 'rejected' | 'unreadable';

export interface DocumentSummary {
    id: string;
    file_name: string;
    status: DocumentStatus;
    note: string | null;
    created_at: string;
    order_number: string | null;
    customer_name: string | null;
}

export interface DocumentDetail extends DocumentSummary {
    pages: Page[];
    reading: Reading | null;
    order: ApprovedOrder | null;
}

export interface ApprovedOrder {
    draft: Draft;
    corrected: string[];
    delivery: 'off' | 'waiting' | 'delivered' | 'failed';
    delivery_message: string | null;
}

/** The fields that a person changed, like "total" or "items.0.sku". */
export function changedFields(before: Draft, after: Draft): string[] {
    const changed: string[] = ORDER_FIELDS.filter((field) => before[field] !== after[field]);

    for (let i = 0; i < Math.max(before.items.length, after.items.length); i++) {
        for (const field of ITEM_FIELDS) {
            if (before.items[i]?.[field] !== after.items[i]?.[field]) changed.push(`items.${i}.${field}`);
        }
    }

    return changed;
}

/** Removes the data of one item from a record with keys like "items.0.sku", and moves the next ones up. */
export function withoutItem<T>(record: Record<string, T>, removed: number): Record<string, T> {
    return Object.fromEntries(
        Object.entries(record).flatMap(([key, value]) => {
            const [group, index, field] = key.split('.');
            if (group !== 'items' || Number(index) < removed) return [[key, value]];
            return Number(index) === removed ? [] : [[`items.${Number(index) - 1}.${field}`, value]];
        }),
    );
}
