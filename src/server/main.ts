import { createApp } from './app.ts';
import { config } from './config.ts';
import { boss, pool, prepareDatabase } from './db.ts';
import { prepareStorage } from './storage.ts';

await prepareDatabase();
await prepareStorage();

const app = await createApp();
await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`The app is ready on port ${config.port}.`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void app.close().then(() => boss.stop()).then(() => pool.end()).then(() => process.exit(0)));
}
