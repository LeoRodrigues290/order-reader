import type { Box, Line, Source } from './reading.ts';

/** Words with a gap this wide, in line heights, are in different columns. */
const COLUMN_GAP = 1.2;
const COLUMN_MARK = ' | ';

/** The text of a line, as the AI sees it: "CABLE-1M | 2 | $49.90". */
export function lineText(line: Line, pageRatio = 1): string {
    return line.words.map((word, i) => (i === 0 ? '' : separator(line.words[i - 1]!, word, pageRatio)) + word.text).join('');
}

/**
 * Finds a text in a line and gives its place on the page. Returns null when the text is not there,
 * so a value that the AI made up never gets into the form.
 */
export function locate(line: Line, text: string, pageRatio = 1): Source | null {
    const wanted = text.trim().replace(/\s+/g, ' ');
    const full = lineText(line, pageRatio);
    if (wanted === '') return null;

    for (let start = full.indexOf(wanted); start !== -1; start = full.indexOf(wanted, start + 1)) {
        const end = start + wanted.length;
        if (isCut(full, start) || isCut(full, end)) continue;

        const words: Box[] = [];
        let position = 0;
        line.words.forEach((word, i) => {
            if (i > 0) position += separator(line.words[i - 1]!, word, pageRatio).length;
            if (position < end && position + word.text.length > start) words.push(word);
            position += word.text.length;
        });
        return { page: line.page, box: around(words) };
    }

    return null;
}

/** The first and last word of the column that has this word. */
export function cellAround(line: Line, index: number, pageRatio = 1): [number, number] {
    const isColumn = (i: number) => separator(line.words[i]!, line.words[i + 1]!, pageRatio) === COLUMN_MARK;
    let [first, last] = [index, index];
    while (first > 0 && !isColumn(first - 1)) first--;
    while (last < line.words.length - 1 && !isColumn(last)) last++;

    return [first, last];
}

export function around(boxes: Box[]): Box {
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));

    return {
        x,
        y,
        width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
        height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
    };
}

function separator(before: Box, after: Box, pageRatio: number): string {
    return after.x - (before.x + before.width) > before.height * pageRatio * COLUMN_GAP ? COLUMN_MARK : ' ';
}

/** True when a position splits a word or a number: "49" is not a match in "1490", "49.90" or "1,490". */
function isCut(text: string, position: number): boolean {
    const [before, after] = [text.slice(0, position), text.slice(position)];

    return (/[\p{L}\d]$/u.test(before) && /^[\p{L}\d]/u.test(after)) || (/\d$/.test(before) && /^[.,]\d/.test(after)) || (/\d[.,]$/.test(before) && /^\d/.test(after));
}
