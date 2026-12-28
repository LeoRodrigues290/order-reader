import type { PDFDocumentProxy } from 'pdfjs-dist';
import { toPage, type TextPiece } from './lines.ts';
import type { Page } from './reading.ts';

const MAX_PAGES = 10;

/** The message is for the person who sent the file. */
export class NoText extends Error {}

export async function extractPages(pdf: PDFDocumentProxy): Promise<Page[]> {
    if (pdf.numPages > MAX_PAGES) throw new NoText(`The file has more than ${MAX_PAGES} pages.`);

    const pages: Page[] = [];
    let nextLine = 1;

    for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const { width, height, transform: view } = page.getViewport({ scale: 1 });
        const { items } = await page.getTextContent();
        const pieces: TextPiece[] = [];

        for (const item of items) {
            if (!('str' in item) || item.str.trim() === '') continue;
            const [a, b, , d, e, f] = item.transform as [number, number, number, number, number, number];
            // Text that is not horizontal, like a watermark, is not part of an order.
            if (Math.abs(b) > 0.01 * Math.abs(a)) continue;

            const size = Math.abs(d);
            const x = view[0]! * e + view[2]! * f + view[4]!;
            const baseline = view[1]! * e + view[3]! * f + view[5]!;
            pieces.push({ text: item.str, x, y: baseline - size * 0.8, width: item.width, height: size });
        }

        const result = toPage(pieces, width, height, number, nextLine);
        nextLine += result.lines.length;
        pages.push(result);
    }

    if (nextLine === 1) throw new NoText('The file has no text. It is probably a scan, and this service does not read images.');

    return pages;
}
