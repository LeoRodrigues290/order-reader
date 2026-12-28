import { z } from 'zod';
import { locate } from '../shared/locate.ts';
import { parseField } from '../shared/parse.ts';
import { emptyDraft, emptyItem, ITEM_FIELDS, ORDER_FIELDS, type ItemField, type Line, type OrderField, type Page, type Reading } from '../shared/reading.ts';

/** An empty text means that the PDF does not have the field. With null in its place, small models answer null for everything. */
const place = z.strictObject({ text: z.string(), line: z.number() });
const fields = <T extends string>(names: readonly T[]) => Object.fromEntries(names.map((name) => [name, place])) as Record<T, typeof place>;
/** What the AI must answer: a place in the PDF for each field. The items come last, because a small model finds the fields of the order better at the start. */
export const answerSchema = z.strictObject({ ...fields(ORDER_FIELDS), items: z.array(z.strictObject(fields(ITEM_FIELDS))) });

export type Answer = z.infer<typeof answerSchema>;

/**
 * The AI only says where each value is. This reads the value from the PDF, so a number that is not
 * in the PDF never gets into the form.
 */
export function readAnswer(answer: Answer, pages: Page[]): Reading {
    const lines = new Map<number, [Line, number]>(pages.flatMap((page) => page.lines.map((line) => [line.number, [line, page.ratio]])));
    const reading: Reading = { draft: { ...emptyDraft(), items: [] }, sources: {}, refused: {} };

    const read = (field: OrderField | ItemField, key: string, found: Answer['total']): string => {
        if (found.text.trim() === '') return '';

        const [line, ratio] = lines.get(found.line) ?? [];
        const source = line && locate(line, found.text, ratio);
        if (!source) {
            reading.refused[key] = 'The AI gave a text that is not in this place of the PDF.';
            return '';
        }

        reading.sources[key] = source;
        const value = parseField(field, found.text);
        if (value === null) reading.refused[key] = `The PDF says "${found.text.trim()}". This can have more than one meaning.`;
        return value ?? '';
    };

    for (const field of ORDER_FIELDS) reading.draft[field] = read(field, field, answer[field]);
    answer.items.forEach((item, i) => {
        const draft = emptyItem();
        for (const field of ITEM_FIELDS) draft[field] = read(field, `items.${i}.${field}`, item[field]);
        reading.draft.items.push(draft);
    });
    if (reading.draft.items.length === 0) reading.draft.items.push(emptyItem());

    return reading;
}
