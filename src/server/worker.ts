import { boss, prepareDatabase } from './db.ts';
import { startJobs } from './jobs.ts';

await prepareDatabase();
await startJobs();
console.log('The worker is ready.');

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void boss.stop({ graceful: true, timeout: 8000 }).then(() => process.exit(0)));
}
