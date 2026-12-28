import { createHmac } from 'node:crypto';
import type { Order } from '../shared/order.ts';

/** The other system understood the order and does not want it. A new try gives the same answer. */
export class Refused extends Error {}

/**
 * Sends an approved order. The names of the fields and the signature are the same as in https://github.com/LeoRodrigues290/order-bridge.
 * The same order can arrive twice, for example after a lost answer, so the other system must check the order number.
 */
export async function sendOrder(webhook: { url: string; secret: string }, order: Order): Promise<void> {
    const body = JSON.stringify({
        order_id: order.order_number,
        placed_at: `${order.order_date}T00:00:00Z`,
        currency: order.currency,
        total_cents: order.total_cents,
        shipping_cents: order.shipping_cents,
        tax_cents: order.tax_cents,
        customer: { name: order.customer_name, email: order.customer_email },
        items: order.items,
    });
    const timestamp = String(Math.floor(Date.now() / 1000));

    const response = await fetch(webhook.url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Webhook-Timestamp': timestamp,
            'X-Webhook-Signature': createHmac('sha256', webhook.secret).update(`${timestamp}.${body}`).digest('hex'),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
    });

    if (response.ok) return;

    const message = `The other system answered HTTP ${response.status}.`;
    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) throw new Refused(message);
    throw new Error(message);
}
