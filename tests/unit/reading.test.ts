import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { perfectAnswer } from '../../samples/answer.ts';
import { samples } from '../../samples/orders.ts';
import { AiError, askAi } from '../../src/server/ai.ts';
import { readAnswer, type Answer } from '../../src/server/answer.ts';
import { readPdf, UnreadablePdf } from '../../src/server/pdf.ts';
import { lineText } from '../../src/shared/locate.ts';
import { ITEM_FIELDS, ORDER_FIELDS, type Page } from '../../src/shared/reading.ts';

const open = async (file: string) => readPdf(await readFile(new URL(`../../samples/${file}.pdf`, import.meta.url)));
const empty = { text: '', line: 0 };
const nothing = { ...Object.fromEntries(ORDER_FIELDS.map((field) => [field, empty])), items: [] } as unknown as Answer;
const lineWith = (pages: Page[], text: string) => pages.flatMap((page) => page.lines).find((line) => lineText(line).includes(text))!.number;

let server: Server | undefined;
afterEach(() => server?.close());

/** A small AI service that always gives the same answer. */
async function fakeAi(status: number, content: string): Promise<{ url: string; requests: string[] }> {
    const requests: string[] = [];
    server = createServer((request, response) => {
        let body = '';
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
            requests.push(body);
            response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content } }] }));
        });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests };
}

test.each(samples.map((sample) => sample.file))('finds each expected text in %s.pdf', async (file) => {
    const { rows, details, buyer } = samples.find((sample) => sample.file === file)!;
    const text = (await open(file)).flatMap((page) => page.lines.map((line) => lineText(line, page.ratio))).join('\n');

    for (const row of rows) expect(text).toContain(row.join(' | '));
    for (const value of [buyer[0], ...details.map((detail) => detail[1])]) expect(text).toContain(value);
});

test.each(samples)('a perfect answer for $file.pdf gives the expected form', async (sample) => {
    const pages = await open(sample.file);
    const reading = readAnswer(perfectAnswer(sample, pages), pages);

    expect(reading.draft).toEqual(sample.expected);
    expect(Object.keys(reading.refused)).toEqual(Object.keys(sample.unclear ?? {}));
});

test('line numbers continue on the second page', async () => {
    const pages = await open('two-pages');
    const numbers = pages.flatMap((page) => page.lines.map((line) => line.number));

    expect(pages).toHaveLength(2);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
});

test('a file that is not a PDF is unreadable', async () => {
    await expect(readPdf(Buffer.from('%PDF-1.7 but not really'))).rejects.toThrow(UnreadablePdf);
});

test('a value comes from the PDF, with its place', async () => {
    const pages = await open('shipping-and-tax');
    const line = lineWith(pages, 'Order total');
    const reading = readAnswer({ ...nothing, total: { line, text: '$3,071.36' } }, pages);

    expect(reading.draft.total).toBe('3071.36');
    expect(reading.sources.total).toMatchObject({ page: 1 });
    expect(reading.sources.total!.box.x).toBeGreaterThan(0.7);
    expect(reading.refused).toEqual({});
});

test.each([
    ['a value that is not in the line', '$9,999.00'],
    ['a part of a number', '071.36'],
    ['a number without its decimals', '$3,071'],
])('refuses %s', async (_, text) => {
    const pages = await open('shipping-and-tax');
    const reading = readAnswer({ ...nothing, total: { line: lineWith(pages, 'Order total'), text } }, pages);

    expect(reading.draft.total).toBe('');
    expect(reading.sources).toEqual({});
    expect(reading.refused.total).toContain('not in this place');
});

test('refuses a line that does not exist', async () => {
    const reading = readAnswer({ ...nothing, total: { line: 999, text: '213.50' } }, await open('simple'));

    expect(reading.draft.total).toBe('');
    expect(reading.refused.total).toBeDefined();
});

test('leaves an unclear date empty and says why', async () => {
    const pages = await open('unclear-date');
    const reading = readAnswer({ ...nothing, order_date: { line: lineWith(pages, '03/12/2026'), text: '03/12/2026' } }, pages);

    expect(reading.draft.order_date).toBe('');
    expect(reading.sources.order_date).toBeDefined();
    expect(reading.refused.order_date).toContain('03/12/2026');
});

test('sends the text of the PDF as data and reads the answer', async () => {
    const pages = await open('trick');
    const item = Object.fromEntries(ITEM_FIELDS.map((field) => [field, empty]));
    const { url, requests } = await fakeAi(200, JSON.stringify({ ...nothing, items: [item] }));

    expect(await askAi({ url, key: 'test', model: 'test', reasoningEffort: undefined }, pages)).toEqual({ ...nothing, items: [item] });

    const body = JSON.parse(requests[0]!);
    expect(body.messages[0].content).not.toContain('Marsh Events');
    expect(body.messages[1]).toMatchObject({ role: 'user', content: expect.stringContaining('10: STAND-M | Microphone stand | 8 | 32.00 | 256.00') });
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body).not.toHaveProperty('reasoning_effort');
});

test.each([
    ['an error', 500, ''],
    ['a text that is not JSON', 200, 'Here is your order!'],
    ['a different format', 200, '{"total": "213.50"}'],
])('%s from the AI is an AiError', async (_, status, content) => {
    const { url } = await fakeAi(status, content);
    await expect(askAi({ url, key: '', model: 'test', reasoningEffort: undefined }, await open('simple'))).rejects.toThrow(AiError);
});
