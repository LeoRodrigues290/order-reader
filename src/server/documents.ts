import { createHash } from 'node:crypto';
import { checkDraft, type Order } from '../shared/order.ts';
import { changedFields, emptyDraft, type DocumentDetail, type DocumentSummary, type Draft, type Reading } from '../shared/reading.ts';
import { AiError, askAi, isAiOn } from './ai.ts';
import { readAnswer } from './answer.ts';
import { config } from './config.ts';
import { addJob, DELIVER_QUEUE, pool, READ_QUEUE, transaction } from './db.ts';
import { readPdf, UnreadablePdf } from './pdf.ts';
import { loadFile, saveFile } from './storage.ts';

/** The request is correct, but the document is not in the right state for it. */
export class Conflict extends Error {}

const SUMMARY = `
    d.id, d.file_name, d.status, d.note, d.created_at,
    coalesce(o.data->>'order_number', nullif(d.reading->'draft'->>'order_number', '')) AS order_number,
    coalesce(o.data->>'customer_name', nullif(d.reading->'draft'->>'customer_name', '')) AS customer_name`;

const fileKey = (id: string) => `documents/${id}.pdf`;

export async function addDocument(fileName: string, content: Buffer): Promise<{ id: string; isNew: boolean }> {
    const sha256 = createHash('sha256').update(content).digest('hex');
    const id = crypto.randomUUID();

    const existing = await pool.query<{ id: string }>('SELECT id FROM documents WHERE sha256 = $1', [sha256]);
    if (existing.rows[0]) {
        await readAgain(existing.rows[0].id);
        return { id: existing.rows[0].id, isNew: false };
    }

    // First the file, so a document in the database always has one.
    await saveFile(fileKey(id), content);

    return transaction(async (client) => {
        const added = await client.query(
            'INSERT INTO documents (id, file_name, sha256) VALUES ($1, $2, $3) ON CONFLICT (sha256) DO NOTHING',
            [id, fileName.slice(0, 255), sha256],
        );
        if (added.rowCount === 0) {
            const { rows } = await client.query<{ id: string }>('SELECT id FROM documents WHERE sha256 = $1', [sha256]);
            return { id: rows[0]!.id, isNew: false };
        }
        await addJob(client, READ_QUEUE, id);
        return { id, isNew: true };
    });
}

/** A file that the service could not read gets a new chance when someone sends it again. */
async function readAgain(id: string): Promise<void> {
    await transaction(async (client) => {
        const { rowCount } = await client.query("UPDATE documents SET status = 'reading', note = NULL WHERE id = $1 AND status = 'unreadable'", [id]);
        if (rowCount) await addJob(client, READ_QUEUE, id);
    });
}

export async function listDocuments(): Promise<DocumentSummary[]> {
    const { rows } = await pool.query<DocumentSummary>(
        `SELECT ${SUMMARY} FROM documents d LEFT JOIN orders o ON o.document_id = d.id ORDER BY d.created_at DESC LIMIT 200`,
    );
    return rows;
}

export async function findDocument(id: string): Promise<DocumentDetail | null> {
    const { rows } = await pool.query<DocumentDetail>(
        `SELECT ${SUMMARY}, d.pages, d.reading,
            CASE WHEN o.document_id IS NOT NULL THEN jsonb_build_object(
                'draft', o.draft, 'corrected', to_jsonb(o.corrected),
                'delivery', o.delivery, 'delivery_message', o.delivery_message
            ) END AS "order"
        FROM documents d LEFT JOIN orders o ON o.document_id = d.id WHERE d.id = $1`,
        [id],
    );
    return rows[0] ?? null;
}

export async function loadDocumentFile(id: string): Promise<Uint8Array | null> {
    const { rowCount } = await pool.query('SELECT 1 FROM documents WHERE id = $1', [id]);
    return rowCount ? loadFile(fileKey(id)) : null;
}

/** Runs in the worker. After the last try without the AI, a person can still fill in the form. */
export async function readDocument(id: string, isLastTry: boolean): Promise<void> {
    const { rows } = await pool.query<{ status: string }>('SELECT status FROM documents WHERE id = $1', [id]);
    if (rows[0]?.status !== 'reading') return;

    let pages;
    try {
        pages = await readPdf(await loadFile(fileKey(id)));
    } catch (error) {
        if (!(error instanceof UnreadablePdf) && !isLastTry) throw error;
        if (!(error instanceof UnreadablePdf)) console.error(error);
        const note = error instanceof UnreadablePdf ? error.message : 'The service had a problem with this file. Send it again.';
        await pool.query("UPDATE documents SET status = 'unreadable', note = $2 WHERE id = $1 AND status = 'reading'", [id, note]);
        return;
    }

    let reading: Reading = { draft: emptyDraft(), sources: {}, refused: {} };
    let note: string | null = null;

    if (!isAiOn(config.ai)) {
        note = 'No AI is connected. Choose a field, then click the value in the PDF.';
    } else {
        try {
            reading = readAnswer(await askAi(config.ai, pages), pages);
        } catch (error) {
            if (!(error instanceof AiError) || !isLastTry) throw error;
            console.warn(`Document ${id}: ${error.message}`);
            note = `${error.message} Choose a field, then click the value in the PDF.`;
        }
    }

    await pool.query("UPDATE documents SET status = 'review', pages = $2, reading = $3, note = $4 WHERE id = $1 AND status = 'reading'", [
        id,
        JSON.stringify(pages),
        JSON.stringify(reading),
        note,
    ]);
}

export async function approveDocument(id: string, draft: Draft): Promise<void> {
    const { order, problems } = checkDraft(draft);
    if (!order) throw new Conflict(Object.values(problems)[0]);

    await transaction(async (client) => {
        const { rows } = await client.query<{ reading: Reading }>(
            "UPDATE documents SET status = 'approved', decided_at = now() WHERE id = $1 AND status = 'review' RETURNING reading",
            [id],
        );
        if (!rows[0]) throw new Conflict('Someone already decided about this document.');

        const added = await client.query(
            `INSERT INTO orders (document_id, customer_email, order_number, data, draft, corrected, delivery)
            VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (lower(customer_email), order_number) DO NOTHING`,
            [
                id,
                order.customer_email,
                order.order_number,
                JSON.stringify(order),
                JSON.stringify(draft),
                changedFields(rows[0].reading.draft, draft),
                config.webhook.url ? 'waiting' : 'off',
            ],
        );
        if (added.rowCount === 0) throw new Conflict(`This customer already has an order ${order.order_number}.`);
        if (config.webhook.url) await addJob(client, DELIVER_QUEUE, id);
    });
}

export async function rejectDocument(id: string): Promise<void> {
    const { rowCount } = await pool.query("UPDATE documents SET status = 'rejected', decided_at = now() WHERE id = $1 AND status = 'review'", [id]);
    if (!rowCount) throw new Conflict('Someone already decided about this document.');
}

export async function deliverAgain(id: string): Promise<void> {
    await transaction(async (client) => {
        const { rowCount } = await client.query(
            "UPDATE orders SET delivery = 'waiting', delivery_message = NULL WHERE document_id = $1 AND delivery = 'failed'",
            [id],
        );
        if (!rowCount) throw new Conflict('This order is not waiting for a new delivery.');
        await addJob(client, DELIVER_QUEUE, id);
    });
}

export async function findOrderToDeliver(id: string): Promise<Order | null> {
    const { rows } = await pool.query<{ data: Order }>("SELECT data FROM orders WHERE document_id = $1 AND delivery = 'waiting'", [id]);
    return rows[0]?.data ?? null;
}

export async function saveDelivery(id: string, delivery: 'delivered' | 'failed', message: string | null): Promise<void> {
    await pool.query('UPDATE orders SET delivery = $2, delivery_message = $3 WHERE document_id = $1', [id, delivery, message]);
}
