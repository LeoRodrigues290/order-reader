import { Worker } from 'node:worker_threads';
import type { Page } from '../shared/reading.ts';

/** The file cannot be read, and a new try will not help. The message is for the person who sent it. */
export class UnreadablePdf extends Error {}

const TIMEOUT = 20_000;

/**
 * Anyone can send a file, so it opens in a separate thread with little memory. A file that is made to use
 * all the memory or time stops only that thread.
 */
export function readPdf(content: Uint8Array): Promise<Page[]> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('pdf-thread.ts', import.meta.url), {
            workerData: content,
            resourceLimits: { maxOldGenerationSizeMb: 256 },
        });
        const stop = (action: () => void) => {
            clearTimeout(timer);
            void worker.terminate();
            action();
        };
        const timer = setTimeout(() => stop(() => reject(new UnreadablePdf('The file took too long to open.'))), TIMEOUT);

        worker.once('message', (answer: { pages: Page[] } | { error: string }) =>
            stop(() => ('pages' in answer ? resolve(answer.pages) : reject(new UnreadablePdf(answer.error)))),
        );
        worker.once('error', () => stop(() => reject(new UnreadablePdf('The file is damaged or too complex.'))));
    });
}
