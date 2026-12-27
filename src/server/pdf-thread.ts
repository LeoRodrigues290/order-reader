import { parentPort, workerData } from 'node:worker_threads';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { toPage, type TextPiece } from '../shared/lines.ts';
import type { Page } from '../shared/reading.ts';

const MAX_PAGES = 10;

async function read(content: Uint8Array): Promise<{ pages: Page[] } | { error: string }> {
    const pdf = await getDocument({ data: content, useSystemFonts: false, verbosity: 0 }).promise.catch(
        (error: Error) => (error.name === 'PasswordException' ? 'The file has a password.' : 'The file is not a valid PDF.'),
    );

    if (typeof pdf === 'string') return { error: pdf };
    if (pdf.numPages > MAX_PAGES) return { error: `The file has more than ${MAX_PAGES} pages.` };

    const pages: Page[] = [];
    let nextLine = 1;

    for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const { width, height, transform } = page.getViewport({ scale: 1 });
        const { items } = await page.getTextContent();
        const pieces: TextPiece[] = [];

        for (const item of items) {
            if (!('str' in item) || item.str.trim() === '') continue;
            const [a, b, , d, e, f] = item.transform as number[];
            // Text that is not horizontal, like a watermark, is not part of an order.
            if (Math.abs(b!) > 0.01 * Math.abs(a!)) continue;
            const size = Math.abs(d!);
            const [x, baseline] = [transform[0]! * e! + transform[2]! * f! + transform[4]!, transform[1]! * e! + transform[3]! * f! + transform[5]!];
            pieces.push({ text: item.str, x, y: baseline - size * 0.8, width: item.width, height: size });
        }

        const result = toPage(pieces, width, height, number, nextLine);
        nextLine += result.lines.length;
        pages.push(result);
    }

    if (nextLine === 1) return { error: 'The file has no text. It is probably a scan, and this service does not read images.' };

    return { pages };
}

parentPort!.postMessage(await read(new Uint8Array(workerData as Uint8Array)));
