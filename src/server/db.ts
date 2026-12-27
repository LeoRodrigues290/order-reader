import { readFile } from 'node:fs/promises';
import { Pool, type PoolClient } from 'pg';
import { PgBoss } from 'pg-boss';
import { config } from './config.ts';

export const pool = new Pool({ connectionString: config.databaseUrl });
export const boss = new PgBoss(config.databaseUrl);

export const READ_QUEUE = 'read-document';
export const DELIVER_QUEUE = 'deliver-order';

export async function prepareDatabase(): Promise<void> {
    const schema = await readFile(new URL('schema.sql', import.meta.url), 'utf8');
    await transaction(async (client) => {
        // The app and the worker start together.
        await client.query('SELECT pg_advisory_xact_lock(1)');
        await client.query(schema);
    });

    boss.on('error', (error) => console.error(error));
    await boss.start();
    await boss.createQueue(READ_QUEUE, { retryLimit: 2, retryDelay: 5, retryBackoff: true, expireInSeconds: 300 });
    await boss.createQueue(DELIVER_QUEUE, { retryLimit: 8, retryDelay: 5, retryBackoff: true, expireInSeconds: 60 });
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/** The job is saved in the same transaction as the data, so one never exists without the other. */
export async function addJob(client: PoolClient, queue: string, documentId: string): Promise<void> {
    await boss.send(queue, { documentId }, { db: { executeSql: (text, values) => client.query(text, values) } });
}
