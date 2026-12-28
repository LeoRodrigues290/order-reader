import type { FastifyInstance } from 'fastify';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { perfectAnswer } from '../../samples/answer.ts';
import { samples } from '../../samples/orders.ts';
import { createApp } from '../../src/server/app.ts';
import { config } from '../../src/server/config.ts';
import { boss, pool, prepareDatabase } from '../../src/server/db.ts';
import { readDocument } from '../../src/server/documents.ts';
import { startJobs } from '../../src/server/jobs.ts';
import { readPdf } from '../../src/server/pdf.ts';
import { prepareStorage, saveFile } from '../../src/server/storage.ts';
import type { DocumentDetail, Draft } from '../../src/shared/reading.ts';

let app: FastifyInstance;
const servers: Server[] = [];
const simple = samples.find((sample) => sample.file === 'simple')!;
const { expected } = simple;

beforeAll(async () => {
    await prepareDatabase();
    await prepareStorage();
    await startJobs();
    app = await createApp();
});

beforeEach(async () => {
    await pool.query('TRUNCATE documents, orders');
    Object.assign(config.ai, { url: '', model: '' });
    Object.assign(config.webhook, { url: '', secret: '' });
});

afterAll(async () => {
    servers.forEach((server) => server.close());
    await app.close();
    await boss.stop({ graceful: false });
    await pool.end();
});

async function serve(answer: (request: IncomingMessage, body: string) => [number, unknown]): Promise<string> {
    const server = createServer((request, response) => {
        let body = '';
        request.on('data', (chunk) => (body += chunk));
        request.on('end', () => {
            const [status, data] = answer(request, body);
            response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const sampleFile = (name: string) => readFile(new URL(`../../samples/${name}.pdf`, import.meta.url));

async function upload(content: Buffer, name = 'order.pdf') {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(content)], { type: 'application/pdf' }), name);
    const request = new Request('http://localhost', { method: 'POST', body: form });

    return app.inject({
        method: 'POST',
        url: '/api/documents',
        headers: { 'content-type': request.headers.get('content-type')! },
        payload: Buffer.from(await request.arrayBuffer()),
    });
}

async function find(id: string): Promise<DocumentDetail> {
    return (await app.inject(`/api/documents/${id}`)).json();
}

async function waitFor(id: string, isReady: (document: DocumentDetail) => boolean): Promise<DocumentDetail> {
    return expect
        .poll(() => find(id), { timeout: 10_000, interval: 100 })
        .toSatisfy(isReady)
        .then(() => find(id));
}

const post = (id: string, action: string, payload?: Draft) => app.inject({ method: 'POST', url: `/api/documents/${id}/${action}`, payload });

async function useAi(): Promise<void> {
    const answer = perfectAnswer(simple, await readPdf(await sampleFile('simple')));
    config.ai.url = await serve(() => [200, { choices: [{ message: { content: JSON.stringify(answer) } }] }]);
    config.ai.model = 'test';
}

test('the AI fills in the form, a person approves, and the order goes to the other system', async () => {
    const received: { headers: IncomingMessage['headers']; body: string }[] = [];
    await useAi();
    config.webhook.secret = 'test-secret';
    config.webhook.url = await serve(({ headers }, body) => {
        received.push({ headers, body });
        return [202, {}];
    });

    const sent = await upload(await sampleFile('simple'));
    expect(sent.statusCode).toBe(201);
    const { id } = sent.json();

    const read = await waitFor(id, (document) => document.status === 'review');
    expect(read.reading!.draft).toEqual(expected);
    expect(read.note).toBeNull();

    const approved = await post(id, 'approve', { ...expected, customer_name: 'Lind Studio' });
    expect(approved.json()).toMatchObject({ status: 'approved', customer_name: 'Lind Studio', order: { corrected: ['customer_name'] } });

    await waitFor(id, (document) => document.order?.delivery === 'delivered');
    expect(received).toHaveLength(1);
    const { headers, body } = received[0]!;
    expect(headers['x-webhook-signature']).toBe(createHmac('sha256', 'test-secret').update(`${String(headers['x-webhook-timestamp'])}.${body}`).digest('hex'));
    expect(JSON.parse(body)).toMatchObject({ order_id: 'PO-2041', placed_at: '2026-12-14T00:00:00Z', total_cents: 21350 });
});

test('without an AI, a person fills in the form', async () => {
    const { id } = (await upload(await sampleFile('simple'))).json();
    const document = await waitFor(id, ({ status }) => status === 'review');

    expect(document.note).toContain('No AI is connected');
    expect(document.pages[0]!.lines.length).toBeGreaterThan(5);
    expect((await post(id, 'approve', expected)).json().order).toMatchObject({ delivery: 'off' });
});

test('after the last try, a person can continue without the AI', async () => {
    config.ai.url = await serve(() => [500, {}]);
    config.ai.model = 'test';
    // No job, so this test decides which try is the last one.
    const id = crypto.randomUUID();
    await pool.query("INSERT INTO documents (id, file_name, sha256) VALUES ($1, 'order.pdf', 'test')", [id]);
    await saveFile(`documents/${id}.pdf`, await sampleFile('simple'));

    await expect(readDocument(id, false)).rejects.toThrow('HTTP 500');
    expect((await find(id)).status).toBe('reading');

    await readDocument(id, true);
    expect(await find(id)).toMatchObject({ status: 'review', note: expect.stringContaining('HTTP 500') });
});

test('the same file is saved once', async () => {
    const content = await sampleFile('simple');
    const answers = await Promise.all([upload(content), upload(content), upload(content)]);

    expect(new Set(answers.map((answer) => answer.json().id)).size).toBe(1);
    expect(answers.filter((answer) => answer.json().is_new)).toHaveLength(1);
    expect((await app.inject('/api/documents')).json()).toHaveLength(1);
});

test('two people cannot decide about the same document', async () => {
    const { id } = (await upload(await sampleFile('simple'))).json();
    await waitFor(id, ({ status }) => status === 'review');

    const answers = await Promise.all([post(id, 'approve', expected), post(id, 'approve', expected), post(id, 'reject')]);

    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 409, 409]);
});

test('one customer cannot use an order number twice', async () => {
    for (const [file, status] of [['simple', 200], ['trick', 409]] as const) {
        const { id } = (await upload(await sampleFile(file))).json();
        await waitFor(id, (document) => document.status === 'review');
        const answer = await post(id, 'approve', { ...expected, customer_email: file === 'simple' ? expected.customer_email : expected.customer_email.toUpperCase() });

        expect(answer.statusCode).toBe(status);
        // A refused approval changes nothing.
        expect((await find(id)).status).toBe(status === 200 ? 'approved' : 'review');
    }
});

test('the server checks the form again', async () => {
    const { id } = (await upload(await sampleFile('simple'))).json();
    await waitFor(id, ({ status }) => status === 'review');

    const wrongSum = await post(id, 'approve', { ...expected, total: '1.00' });
    expect([wrongSum.statusCode, wrongSum.json().message]).toEqual([409, 'The items, shipping and tax add up to 213.50.']);
    expect((await post(id, 'approve', { total: 5 } as unknown as Draft)).statusCode).toBe(422);
    expect((await find(id)).status).toBe('review');
});

test('a refused order can go again after a fix in the other system', async () => {
    let status = 422;
    config.webhook.url = await serve(() => [status, {}]);
    const { id } = (await upload(await sampleFile('simple'))).json();
    await waitFor(id, (document) => document.status === 'review');
    await post(id, 'approve', expected);

    const failed = await waitFor(id, (document) => document.order?.delivery === 'failed');
    expect(failed.order!.delivery_message).toContain('HTTP 422');

    status = 202;
    expect((await post(id, 'deliver')).statusCode).toBe(200);
    await waitFor(id, (document) => document.order?.delivery === 'delivered');
    expect((await post(id, 'deliver')).statusCode).toBe(409);
});

test('a broken PDF says why, and can be sent again', async () => {
    const broken = Buffer.from('%PDF-1.7 broken');
    const { id } = (await upload(broken)).json();
    expect((await waitFor(id, ({ status }) => status === 'unreadable')).note).toBe('The file is not a valid PDF.');

    expect((await upload(broken)).json()).toEqual({ id, is_new: false });
    await waitFor(id, ({ status }) => status === 'unreadable');
});

test('refuses other files, large files and unknown documents', async () => {
    expect((await upload(Buffer.from('hello'))).json().message).toBe('This file is not a PDF.');
    expect((await upload(Buffer.alloc(5 * 1024 * 1024 + 1, '%PDF-'))).statusCode).toBe(413);
    expect((await app.inject(`/api/documents/${crypto.randomUUID()}`)).statusCode).toBe(404);
    expect((await app.inject('/api/documents/1')).statusCode).toBe(422);
});

test('gives back the same file', async () => {
    const content = await sampleFile('simple');
    const { id } = (await upload(content)).json();
    const file = await app.inject(`/api/documents/${id}/file`);

    expect(file.rawPayload.equals(content)).toBe(true);
    expect(file.headers['content-disposition']).toBe('attachment');
});

test('refuses a request from another website', async () => {
    const answer = await app.inject({ method: 'POST', url: `/api/documents/${crypto.randomUUID()}/reject`, headers: { 'sec-fetch-site': 'cross-site' } });
    expect(answer.statusCode).toBe(403);
});
