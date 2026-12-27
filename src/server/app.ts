import multipart from '@fastify/multipart';
import files from '@fastify/static';
import fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ITEM_FIELDS, ORDER_FIELDS, type Draft } from '../shared/reading.ts';
import { pool } from './db.ts';
import { addDocument, approveDocument, Conflict, deliverAgain, findDocument, listDocuments, loadDocumentFile, rejectDocument } from './documents.ts';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const text = z.string().max(1000);
const texts = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, text]));
const draftSchema = z.object({ ...texts(ORDER_FIELDS), items: z.array(z.object(texts(ITEM_FIELDS))).max(200) });
const paramsSchema = z.object({ id: z.uuid() });

export async function createApp(): Promise<FastifyInstance> {
    const app = fastify({ logger: { level: 'warn' }, bodyLimit: 1024 * 1024 });
    await app.register(multipart, { limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 0 } });

    app.setErrorHandler((error: FastifyError, request, reply) => {
        if (error instanceof Conflict) return reply.code(409).send({ message: error.message });
        if (error instanceof z.ZodError) return reply.code(422).send({ message: 'The data is not valid.' });
        if (error.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ message: 'The file has more than 5 MB.' });
        if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).send({ message: error.message });
        request.log.error(error);
        return reply.code(500).send({ message: 'The server had a problem. Try again in a moment.' });
    });

    // There is no login, so another website must not be able to send, approve or reject from the browser of a user.
    app.addHook('onRequest', async (request, reply) => {
        const from = request.headers['sec-fetch-site'];
        if (request.method !== 'GET' && from !== undefined && from !== 'same-origin') {
            return reply.code(403).send({ message: 'This request came from another website.' });
        }
    });

    app.addHook('onSend', async (_request, reply) => {
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'");
    });

    app.get('/up', async () => {
        await pool.query('SELECT 1');
        return { status: 'ok' };
    });

    app.get('/api/documents', () => listDocuments());

    app.post('/api/documents', async (request, reply) => {
        const file = await request.file();
        if (!file) return reply.code(422).send({ message: 'Choose a PDF file.' });

        const content = await file.toBuffer();
        if (!content.subarray(0, 1024).includes('%PDF-')) return reply.code(422).send({ message: 'This file is not a PDF.' });

        const { id, isNew } = await addDocument(file.filename, content);
        return reply.code(isNew ? 201 : 200).send({ id, is_new: isNew });
    });

    app.get('/api/documents/:id', async (request, reply) => {
        const document = await findDocument(paramsSchema.parse(request.params).id);
        return document ?? reply.code(404).send({ message: 'There is no such document.' });
    });

    app.get('/api/documents/:id/file', async (request, reply) => {
        const content = await loadDocumentFile(paramsSchema.parse(request.params).id);
        if (!content) return reply.code(404).send({ message: 'There is no such document.' });
        return reply.type('application/pdf').header('Content-Disposition', 'attachment').send(Buffer.from(content));
    });

    app.post('/api/documents/:id/approve', async (request, reply) => {
        const { id } = paramsSchema.parse(request.params);
        await approveDocument(id, draftSchema.parse(request.body) as Draft);
        return reply.send(await findDocument(id));
    });

    app.post('/api/documents/:id/reject', async (request, reply) => {
        const { id } = paramsSchema.parse(request.params);
        await rejectDocument(id);
        return reply.send(await findDocument(id));
    });

    app.post('/api/documents/:id/deliver', async (request, reply) => {
        const { id } = paramsSchema.parse(request.params);
        await deliverAgain(id);
        return reply.send(await findDocument(id));
    });

    const web = fileURLToPath(new URL('../../dist/web', import.meta.url));
    if (existsSync(web)) await app.register(files, { root: web });

    return app;
}
