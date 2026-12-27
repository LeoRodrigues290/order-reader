import type { Line, Page, Word } from './reading.ts';

/** A part of the text of a PDF, in points, from the top left corner of the page. */
export interface TextPiece {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

/** A PDF has only loose pieces of text. This puts them in lines, from top to bottom and left to right. */
export function toPage(pieces: TextPiece[], width: number, height: number, page: number, firstLine: number): Page {
    const words = pieces.flatMap(splitWords).sort((a, b) => a.y - b.y);
    const rows: TextPiece[][] = [];

    for (const word of words) {
        const middle = word.y + word.height / 2;
        const row = rows.at(-1);
        const first = row?.[0];
        if (row && first && middle < first.y + first.height && middle > first.y) {
            row.push(word);
        } else {
            rows.push([word]);
        }
    }

    const lines: Line[] = rows.map((row, i) => ({
        number: firstLine + i,
        page,
        words: row
            .sort((a, b) => a.x - b.x)
            .map((word): Word => ({
                text: word.text,
                x: word.x / width,
                y: word.y / height,
                width: word.width / width,
                height: word.height / height,
            })),
    }));

    return { number: page, ratio: height / width, lines };
}

/** The PDF gives the width of the piece, so the place of each word inside it is close, not exact. */
function splitWords(piece: TextPiece): TextPiece[] {
    const letter = piece.width / piece.text.length;

    return [...piece.text.matchAll(/\S+/g)].map((match) => ({
        text: match[0],
        x: piece.x + match.index * letter,
        y: piece.y,
        width: match[0].length * letter,
        height: piece.height,
    }));
}
