import { parentPort, workerData } from 'node:worker_threads';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPages, NoText } from '../shared/extract.ts';
import type { Page } from '../shared/reading.ts';

async function read(content: Uint8Array): Promise<{ pages: Page[] } | { error: string }> {
    try {
        const pdf = await getDocument({ data: content, useSystemFonts: false, verbosity: 0 }).promise;
        return { pages: await extractPages(pdf) };
    } catch (error) {
        if (error instanceof NoText) return { error: error.message };
        return { error: (error as Error).name === 'PasswordException' ? 'The file has a password.' : 'The file is not a valid PDF.' };
    }
}

parentPort!.postMessage(await read(new Uint8Array(workerData as Uint8Array)));
