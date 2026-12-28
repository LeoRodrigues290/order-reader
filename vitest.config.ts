import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        projects: [
            { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
            {
                test: {
                    name: 'service',
                    include: ['tests/service/**/*.test.ts'],
                    testTimeout: 20_000,
                    env: {
                        DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://order_reader:order_reader@127.0.0.1:55432/order_reader',
                        S3_BUCKET: 'order-reader-test',
                        S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:59090',
                        AWS_REGION: 'us-east-1',
                        AWS_ACCESS_KEY_ID: 'test',
                        AWS_SECRET_ACCESS_KEY: 'test',
                        AI_URL: '',
                        AI_MODEL: '',
                        WEBHOOK_URL: '',
                    },
                },
            },
        ],
    },
});
