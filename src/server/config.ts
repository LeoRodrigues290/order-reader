const env = process.env;

function required(name: string): string {
    const value = env[name];
    if (!value) throw new Error(`Set ${name}. See compose.yml.`);
    return value;
}

export const config = {
    port: Number(env.PORT ?? 3000),
    databaseUrl: required('DATABASE_URL'),
    s3: {
        bucket: required('S3_BUCKET'),
        /** Only for a local copy of S3. */
        endpoint: env.S3_ENDPOINT || undefined,
    },
    /** Any service with an OpenAI-compatible chat API. Without it, a person fills in the form. */
    ai: {
        url: env.AI_URL || '',
        key: env.AI_KEY || '',
        model: env.AI_MODEL || '',
        reasoningEffort: env.AI_REASONING_EFFORT || undefined,
    },
    /** Approved orders go to this address. Without it, they stay only here. */
    webhook: {
        url: env.WEBHOOK_URL || '',
        secret: env.WEBHOOK_SECRET || '',
    },
};

export type AiConfig = typeof config.ai;
