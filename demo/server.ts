import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { perfectAnswer } from '../samples/answer.ts';
import { samples } from '../samples/orders.ts';
import { readAnswer } from '../src/server/answer.ts';
import { extractPages, NoText } from '../src/shared/extract.ts';
import { checkDraft } from '../src/shared/order.ts';
import { changedFields, emptyDraft, type DocumentDetail, type DocumentSummary, type Draft } from '../src/shared/reading.ts';

/**
 * A copy of the API that runs in the browser, for a page without a server. It reads the PDF with the same
 * code as the service. The samples have a ready answer in place of the AI, and other files have none.
 */
GlobalWorkerOptions.workerSrc = workerUrl;

interface Saved extends DocumentDetail {
    file: ArrayBuffer;
    key: string;
}

const documents: Saved[] = [];
const files = import.meta.glob<string>('../samples/*.pdf', { query: '?url', import: 'default', eager: true });
const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

class Problem extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export async function startServer(): Promise<void> {
    const realFetch = window.fetch.bind(window);

    const ages = { 'european-numbers': 64, 'unclear-date': 41, 'shipping-and-tax': 26, letter: 12 };
    for (const [name, minutes] of Object.entries(ages)) {
        const file = await (await realFetch(files[`../samples/${name}.pdf`]!)).arrayBuffer();
        const document = await add(`${name}.pdf`, file, new Date(Date.now() - minutes * 60_000));
        await read(document);
        if (name === 'european-numbers') approve(document, document.reading!.draft);
    }

    window.fetch = async (input, init) => {
        const path = new URL(input instanceof Request ? input.url : input, window.location.href).pathname;
        if (!path.startsWith('/api/')) return realFetch(input, init);

        try {
            await wait(150);
            return await answer(path.split('/').slice(3), init);
        } catch (error) {
            if (error instanceof Problem) return Response.json({ message: error.message }, { status: error.status });
            throw error;
        }
    };
}

async function answer([id, action]: string[], init?: RequestInit): Promise<Response> {
    if (!id) {
        if (init?.method !== 'POST') return Response.json(documents.toReversed().map(summary));

        const file = (init.body as FormData).get('file') as File;
        if (file.size > 5 * 1024 * 1024) throw new Problem(413, 'The file has more than 5 MB.');
        const content = await file.arrayBuffer();
        if (!new TextDecoder('latin1').decode(content.slice(0, 1024)).includes('%PDF-')) throw new Problem(422, 'This file is not a PDF.');

        const count = documents.length;
        const document = await add(file.name, content, new Date());
        const isNew = documents.length > count;
        if (isNew) void wait(1400).then(() => read(document));
        return Response.json({ id: document.id, is_new: isNew });
    }

    const document = documents.find((one) => one.id === id);
    if (!document) throw new Problem(404, 'There is no such document.');
    if (action === 'file') return new Response(document.file.slice(0));

    if (action === 'approve' || action === 'reject') {
        if (document.status !== 'review') throw new Problem(409, 'Someone already decided about this document.');
        if (action === 'reject') document.status = 'rejected';
        else approve(document, JSON.parse(init!.body as string) as Draft);
    }

    const { file: _file, key: _key, ...detail } = document;
    return Response.json({ ...detail, ...summary(document) });
}

async function add(fileName: string, file: ArrayBuffer, date: Date): Promise<Saved> {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
    const key = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const existing = documents.find((one) => one.key === key);
    if (existing) return existing;

    const document: Saved = {
        id: key.slice(0, 12), key, file, file_name: fileName, status: 'reading', note: null, created_at: date.toISOString(),
        order_number: null, customer_name: null, pages: [], reading: null, order: null,
    };
    documents.push(document);
    return document;
}

async function read(document: Saved): Promise<void> {
    try {
        const pdf = await getDocument({ data: document.file.slice(0) }).promise;
        document.pages = await extractPages(pdf);
    } catch (error) {
        document.status = 'unreadable';
        document.note = error instanceof NoText ? error.message : 'The file is not a valid PDF.';
        return;
    }

    const text = document.pages.flatMap((page) => page.lines.flatMap((line) => line.words.map((word) => word.text))).join(' ');
    const sample = samples.find(({ expected }) => expected.order_number && text.includes(expected.order_number) && text.includes(expected.customer_name));

    if (sample) {
        document.reading = readAnswer(perfectAnswer(sample, document.pages), document.pages);
    } else {
        document.reading = { draft: emptyDraft(), sources: {}, refused: {} };
        document.note = 'This demo has no AI for your own files. Choose a field, then click the value in the PDF.';
    }
    document.status = 'review';
}

function approve(document: Saved, draft: Draft): void {
    const { order, problems } = checkDraft(draft);
    if (!order) throw new Problem(409, Object.values(problems)[0]!);

    const isRepeated = documents.some(
        ({ order: other }) => other?.draft.order_number === order.order_number && other.draft.customer_email.toLowerCase() === order.customer_email.toLowerCase(),
    );
    if (isRepeated) throw new Problem(409, `This customer already has an order ${order.order_number}.`);

    document.status = 'approved';
    document.order = { draft, corrected: changedFields(document.reading!.draft, draft), delivery: 'waiting', delivery_message: null };
    void wait(1800).then(() => (document.order!.delivery = 'delivered'));
}

function summary({ id, file_name, status, note, created_at, reading, order }: Saved): DocumentSummary {
    const draft = order?.draft ?? reading?.draft;
    return { id, file_name, status, note, created_at, order_number: draft?.order_number || null, customer_name: draft?.customer_name || null };
}
