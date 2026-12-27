import type { JobWithMetadata } from 'pg-boss';
import { config } from './config.ts';
import { boss, DELIVER_QUEUE, prepareDatabase, READ_QUEUE } from './db.ts';
import { findOrderToDeliver, readDocument, saveDelivery } from './documents.ts';
import { Refused, sendOrder } from './webhook.ts';

type Job = { documentId: string };
const options = { includeMetadata: true, pollingIntervalSeconds: 1 } as const;

await prepareDatabase();

await boss.work(READ_QUEUE, options, async ([job]: JobWithMetadata<Job>[]) => {
    await readDocument(job!.data.documentId, job!.retryCount >= job!.retryLimit);
});

await boss.work(DELIVER_QUEUE, options, async ([job]: JobWithMetadata<Job>[]) => {
    const { documentId } = job!.data;
    const order = await findOrderToDeliver(documentId);
    if (!order) return;

    try {
        await sendOrder(config.webhook, order);
        await saveDelivery(documentId, 'delivered', null);
    } catch (error) {
        if (!(error instanceof Refused) && job!.retryCount < job!.retryLimit) throw error;
        await saveDelivery(documentId, 'failed', error instanceof Refused ? error.message : 'The other system did not answer after many tries.');
    }
});

console.log('The worker is ready.');

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void boss.stop({ graceful: true, timeout: 8000 }).then(() => process.exit(0)));
}
