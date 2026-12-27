import './demo.css';
import { startServer } from './server.ts';

await startServer();
await import('../src/web/main.tsx');
