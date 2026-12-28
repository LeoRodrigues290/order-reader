import { readFile } from 'node:fs/promises';
import { samples } from '../samples/orders.ts';
import { askAi } from '../src/server/ai.ts';
import { readAnswer } from '../src/server/answer.ts';
import { readPdf } from '../src/server/pdf.ts';
import { checkDraft } from '../src/shared/order.ts';
import { ITEM_FIELDS, ORDER_FIELDS, type Draft } from '../src/shared/reading.ts';

/**
 * Compares the AI with what a careful person would type. An empty field costs a person some seconds,
 * but a wrong value can become a wrong order, so the two have separate counts.
 *
 * AI_URL=... AI_KEY=... AI_MODEL=... npm run eval [sample...]
 */
const ai = {
    url: process.env.AI_URL ?? '',
    key: process.env.AI_KEY ?? '',
    model: process.env.AI_MODEL ?? '',
    reasoningEffort: process.env.AI_REASONING_EFFORT || undefined,
};
if (!ai.url || !ai.model) throw new Error('Set AI_URL and AI_MODEL.');

const chosen = process.argv.slice(2);
const sum = { correct: 0, empty: 0, wrong: 0 };

for (const { file, expected } of samples.filter((sample) => chosen.length === 0 || chosen.includes(sample.file))) {
    const start = performance.now();
    try {
        const pages = await readPdf(await readFile(new URL(`../samples/${file}.pdf`, import.meta.url)));
        const { draft, refused } = readAnswer(await askAi(ai, pages), pages);
        const [found, wanted] = [flatten(draft), flatten(expected)];
        const count = { correct: 0, empty: 0, wrong: 0 };
        const notes: string[] = [];

        for (const key of new Set([...Object.keys(wanted), ...Object.keys(found)])) {
            const [value, right] = [found[key] ?? '', wanted[key] ?? ''];
            const result = value === right ? 'correct' : value === '' ? 'empty' : 'wrong';
            count[result]++;
            sum[result]++;
            if (result !== 'correct') notes.push(`    ${key}: ${JSON.stringify(value)}, expected ${JSON.stringify(right)}${refused[key] ? ` (${refused[key]})` : ''}`);
        }

        // The worst result: wrong values that a person could approve without a warning.
        const isSilent = count.wrong > 0 && checkDraft(draft).order !== null;
        const seconds = ((performance.now() - start) / 1000).toFixed(1);
        console.log(`${file}: ${count.correct} correct, ${count.empty} empty, ${count.wrong} wrong${isSilent ? ', NO WARNING' : ''} (${seconds} s)`);
        if (notes.length > 0) console.log(notes.slice(0, 12).join('\n'));
    } catch (error) {
        console.log(`${file}: ${(error as Error).message}`);
        process.exitCode = 1;
    }
}

console.log(`\nAll: ${sum.correct} correct, ${sum.empty} empty, ${sum.wrong} wrong`);

function flatten({ items, ...fields }: Draft): Record<string, string> {
    return Object.fromEntries<string>([
        ...ORDER_FIELDS.map((field) => [field, fields[field]] as const),
        ...items.flatMap((item, i) => ITEM_FIELDS.map((field) => [`items.${i}.${field}`, item[field]] as const)),
    ]);
}
