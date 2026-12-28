import type { Answer } from '../src/server/answer.ts';
import { cellAround } from '../src/shared/locate.ts';
import { parseField } from '../src/shared/parse.ts';
import { ITEM_FIELDS, ORDER_FIELDS, type ItemField, type Line, type OrderField, type Page } from '../src/shared/reading.ts';
import type { Sample } from './orders.ts';

type Place = Answer['total'];

const NOTHING: Place = { text: '', line: 0 };

/** The answer that a perfect AI gives for a sample. The tests and the live demo use it in place of an AI. */
export function perfectAnswer(sample: Sample, pages: Page[]): Answer {
    const lines = pages.flatMap((page) => page.lines);
    const ratio = pages[0]!.ratio;
    const from = (text: string) => Math.max(0, lines.findIndex((line) => textOf(line).includes(text)));

    const fields = ORDER_FIELDS.map((field): [OrderField, Place] => {
        const unclear = sample.unclear?.[field];
        if (unclear) return [field, { line: lines[from(unclear)]!.number, text: unclear }];
        // The total is also in the lines of the items, so search from the end.
        const order = ['shipping', 'tax', 'total'].includes(field) ? lines.toReversed() : lines;
        return [field, search(order, field, sample.expected[field], ratio)];
    });

    const items = sample.expected.items.map((item) => {
        const line = lines[from(item.sku)]!;
        return Object.fromEntries(ITEM_FIELDS.map((field) => [field, search([line], field, item[field], ratio)]));
    });

    return { ...Object.fromEntries(fields), items } as Answer;
}

function textOf(line: Line): string {
    return line.words.map((word) => word.text).join(' ');
}

function search(lines: Line[], field: OrderField | ItemField, value: string, ratio: number): Place {
    if (value === '') return NOTHING;

    for (const line of lines) {
        for (let i = 0; i < line.words.length; i++) {
            const [first, last] = cellAround(line, i, ratio);
            const cell = line.words.slice(first, last + 1).map((word) => word.text).join(' ');
            for (const text of [cell, line.words[i]!.text]) {
                if (parseField(field, text) === value) return { line: line.number, text };
            }
        }
        // A value in the middle of a sentence.
        const inside = [value, `$${value}`].find((text) => textOf(line).includes(text));
        if (inside) return { line: line.number, text: inside };
    }

    throw new Error(`"${value}" is not in the PDF.`);
}
