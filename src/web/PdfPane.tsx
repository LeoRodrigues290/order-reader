import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { around, cellAround, lineText } from '../shared/locate.ts';
import type { Box, Line, Page, Source } from '../shared/reading.ts';
import { fetchFile } from './api.ts';

GlobalWorkerOptions.workerSrc = workerUrl;

/** What a person chose in the PDF. One word is often enough, and sometimes the whole column is necessary. */
export interface Pick {
    word: Choice;
    cell: Choice;
    /** With a drag, the person already chose the exact text. */
    isExact: boolean;
}

export interface Choice {
    text: string;
    source: Source;
}

interface Props {
    id: string;
    pages: Page[];
    marks: Source[];
    active: Source | null;
    /** Null when the document cannot change anymore. */
    onPick: ((pick: Pick) => void) | null;
}

export function PdfPane({ id, pages, marks, active, onPick }: Props) {
    const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
    const [error, setError] = useState('');
    const pane = useRef<HTMLDivElement>(null);
    const mark = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let isOpen = true;
        const loading = fetchFile(id).then((data) => getDocument({ data }));
        loading
            .then((task) => task.promise)
            .then((document) => isOpen && setPdf(document))
            .catch(() => isOpen && setError('The PDF did not open. Reload the page.'));
        return () => {
            isOpen = false;
            void loading.then((task) => task.destroy()).catch(() => undefined);
        };
    }, [id]);

    useEffect(() => {
        const [outer, inner] = [pane.current, mark.current];
        if (!active || !outer || !inner) return;
        const [view, place] = [outer.getBoundingClientRect(), inner.getBoundingClientRect()];
        const isVisible = place.top >= view.top + 24 && place.bottom <= view.bottom - 24 && place.left >= view.left && place.right <= view.right;
        if (isVisible) return;

        outer.scrollTo({
            top: outer.scrollTop + place.top - view.top - (view.height - place.height) / 2,
            left: outer.scrollLeft + place.left - view.left - (view.width - place.width) / 2,
            behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
    }, [active, pdf]);

    return (
        <div className="desk" ref={pane} tabIndex={0} role="region" aria-label="The PDF">
            {error && <p role="alert">{error}</p>}
            {pages.map((page) => (
                <div key={page.number} className="paper" style={{ aspectRatio: 1 / page.ratio }}>
                    {pdf && <Canvas pdf={pdf} number={page.number} />}
                    {marks
                        .filter((source) => source.page === page.number && source !== active)
                        .map((source, i) => (
                            <div key={i} className="mark" style={place(source.box)} />
                        ))}
                    {active?.page === page.number && (
                        <div ref={mark} key={`${active.box.x} ${active.box.y}`} className="mark is-active" style={place(active.box)} />
                    )}
                    {onPick && <Picker page={page} onPick={onPick} />}
                    <div className="sr-only">
                        {page.lines.map((line) => (
                            <p key={line.number}>{lineText(line, page.ratio)}</p>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

function Canvas({ pdf, number }: { pdf: PDFDocumentProxy; number: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        let cancel = () => {};
        let isOpen = true;
        void pdf.getPage(number).then((page) => {
            if (!isOpen || !canvas.current) return;
            const viewport = page.getViewport({ scale: 2 });
            canvas.current.width = viewport.width;
            canvas.current.height = viewport.height;
            const task = page.render({ canvas: canvas.current, viewport });
            cancel = () => task.cancel();
            task.promise.catch(() => undefined);
        });
        return () => {
            isOpen = false;
            cancel();
        };
    }, [pdf, number]);

    return <canvas ref={canvas} aria-hidden />;
}

interface Spot {
    line: Line;
    word: number;
}

/** A click takes the text below it. A drag with the mouse takes the words from the start to the end of the drag. */
function Picker({ page, onPick }: { page: Page; onPick: (pick: Pick) => void }) {
    const [start, setStart] = useState<Spot | null>(null);
    const [end, setEnd] = useState<Spot | null>(null);

    const find = (event: PointerEvent): Spot | null => {
        const area = event.currentTarget.getBoundingClientRect();
        const [x, y] = [(event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height];
        const [marginX, marginY] = [5 / area.width, 4 / area.height];

        for (const line of page.lines) {
            const word = line.words.findIndex(
                (box) => x >= box.x - marginX && x <= box.x + box.width + marginX && y >= box.y - marginY && y <= box.y + box.height + marginY,
            );
            if (word !== -1) return { line, word };
        }
        return null;
    };
    const choose = (line: Line, first: number, last: number): Choice => {
        const words = line.words.slice(first, last + 1);
        return { text: words.map((word) => word.text).join(' '), source: { page: page.number, box: around(words) } };
    };
    const range = (): [Line, number, number] | null => {
        if (!end) return null;
        if (start && start.line === end.line && start.word !== end.word) {
            return [end.line, Math.min(start.word, end.word), Math.max(start.word, end.word)];
        }
        return [end.line, ...cellAround(end.line, end.word, page.ratio)];
    };
    const preview = range();

    return (
        <div
            className={`picker${end ? ' is-on-text' : ''}`}
            // The form keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onPointerDown={(event) => {
                const spot = find(event);
                setStart(event.pointerType === 'mouse' ? spot : null);
                setEnd(spot);
            }}
            onPointerMove={(event) => {
                const spot = find(event);
                // During a drag, the end stays on the line where the drag started.
                if (!start || spot?.line === start.line) setEnd(spot);
            }}
            onPointerLeave={() => {
                setStart(null);
                setEnd(null);
            }}
            onClick={() => {
                const chosen = range();
                setStart(null);
                if (!chosen || !end) return;
                onPick({
                    word: choose(end.line, end.word, end.word),
                    cell: choose(...chosen),
                    isExact: start !== null && start.word !== end.word,
                });
            }}
        >
            {preview && <div className="preview" style={place(choose(...preview).source.box)} />}
        </div>
    );
}

function place(box: Box): CSSProperties {
    return { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` };
}
