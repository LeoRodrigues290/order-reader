import { z } from 'zod';
import type { Draft } from './reading.ts';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'BRL'] as const;

const money = z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Use a value like 49.90.')
    .transform((value) => {
        const [whole, decimals = ''] = value.split('.');
        // Not Number(value) * 100, because 1.15 * 100 is 114.99999999999999.
        return Number(whole) * 100 + Number(decimals.padEnd(2, '0'));
    });
const charge = z.union([z.literal('').transform(() => 0), money]);

const draftSchema = z.object({
    order_number: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._/-]{1,64}$/, 'Use only letters, numbers, dots, dashes and slashes.'),
    order_date: z.iso.date('Use a date like 2026-12-27.'),
    currency: z.enum(CURRENCIES, `Use one of these: ${CURRENCIES.join(', ')}.`),
    customer_name: z.string().trim().min(1, 'The name is missing.').max(255),
    customer_email: z.email('Use a complete email address.').max(255),
    shipping: charge,
    tax: charge,
    total: money,
    items: z
        .array(
            z.object({
                sku: z.string().trim().min(1, 'The product code is missing.').max(64),
                description: z.string().trim().max(500),
                quantity: z
                    .string()
                    .trim()
                    .regex(/^[1-9]\d{0,5}$/, 'Use a whole number.')
                    .transform(Number),
                unit_price: money,
            }),
        )
        .min(1, 'The order has no items.')
        .max(200),
});

export interface Order {
    order_number: string;
    order_date: string;
    currency: string;
    customer_name: string;
    customer_email: string;
    shipping_cents: number;
    tax_cents: number;
    total_cents: number;
    items: { sku: string; description: string; quantity: number; unit_price_cents: number }[];
}

export interface CheckResult {
    /** Null while the draft has a problem. */
    order: Order | null;
    /** The key is a field like "total" or "items.0.sku". */
    problems: Record<string, string>;
}

/** The page runs this check on each change, and the server runs it again before it saves an approval. */
export function checkDraft(draft: Draft): CheckResult {
    const result = draftSchema.safeParse(draft);

    if (!result.success) {
        const problems: Record<string, string> = {};
        for (const issue of result.error.issues) {
            // A charge accepts an empty text or a value, and the message of a union does not help.
            problems[issue.path.join('.')] ??= issue.code === 'invalid_union' ? 'Use a value like 49.90.' : issue.message;
        }
        return { order: null, problems };
    }

    const { shipping, tax, total, items, ...rest } = result.data;
    const sum = shipping + tax + items.reduce((cents, item) => cents + item.quantity * item.unit_price, 0);

    if (sum !== total) {
        return { order: null, problems: { total: `The items, shipping and tax add up to ${formatCents(sum)}.` } };
    }

    return {
        order: {
            ...rest,
            shipping_cents: shipping,
            tax_cents: tax,
            total_cents: total,
            items: items.map(({ unit_price, ...item }) => ({ ...item, unit_price_cents: unit_price })),
        },
        problems: {},
    };
}

export function formatCents(cents: number): string {
    return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
