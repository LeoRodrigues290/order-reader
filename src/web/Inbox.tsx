import { FileText, FileUp } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import type { DocumentSummary } from '../shared/reading.ts';
import { useDocuments, useUpload } from './api.ts';
import { Status } from './Status.tsx';

const EXAMPLES = [
    ['A simple order', new URL('../../samples/simple.pdf', import.meta.url)],
    ['A total that is wrong', new URL('../../samples/wrong-total.pdf', import.meta.url)],
    ['A text for AI systems', new URL('../../samples/trick.pdf', import.meta.url)],
] as const;

export function Inbox() {
    const documents = useDocuments();
    const upload = useUpload();
    const input = useRef<HTMLInputElement>(null);
    const [isOver, setIsOver] = useState(false);

    const send = async (files: Iterable<File>) => {
        const added = [];
        for (const file of files) added.push(await upload.mutateAsync(file).catch(() => null));
        // One file: go to it. Many files: stay on the list.
        if (added.length === 1 && added[0]) window.location.hash = `/${added[0].id}`;
    };
    const sendExample = async (url: URL) => {
        const content = await (await fetch(url)).blob();
        await send([new File([content], url.pathname.split('/').at(-1)!.replace(/-[\w-]{8}\.pdf$/, '.pdf'), { type: 'application/pdf' })]);
    };
    const drop = (event: DragEvent) => {
        event.preventDefault();
        setIsOver(false);
        void send(event.dataTransfer.files);
    };

    const all = documents.data ?? [];
    const waiting = all.filter(({ status }) => status === 'review').length;

    return (
        <main
            className={`inbox${isOver ? ' is-over' : ''}`}
            onDragOver={(event) => {
                event.preventDefault();
                setIsOver(true);
            }}
            onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node) || setIsOver(false)}
            onDrop={drop}
        >
            <header>
                <h1>{title(documents.isPending, all.length, waiting)}</h1>
                <p>Send a purchase order in PDF. The AI fills in the form, and you decide.</p>
                <button className="primary" onClick={() => input.current?.click()} disabled={upload.isPending}>
                    <FileUp size={20} aria-hidden />
                    {upload.isPending ? 'Sending' : 'Add a PDF'}
                </button>
                <span className="drop-hint">or drop it here</span>
                <input
                    ref={input}
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    hidden
                    onChange={(event) => {
                        void send([...(event.target.files ?? [])]);
                        event.target.value = '';
                    }}
                />
                {upload.error && <p role="alert">{upload.error.message}</p>}
            </header>

            <section aria-label="Orders">
                {documents.error && (
                    <div className="message" role="alert">
                        <p>{documents.error.message}</p>
                        <button onClick={() => void documents.refetch()}>Try again</button>
                    </div>
                )}
                {all.length > 0 && (
                    <ul className="rows">
                        {all.map((document) => (
                            <Row key={document.id} document={document} />
                        ))}
                    </ul>
                )}
                {documents.isSuccess && (
                    <div className="examples">
                        <h2>{all.length === 0 ? 'No PDF here? Use one of these.' : 'More examples'}</h2>
                        <div>
                            {EXAMPLES.map(([name, url]) => (
                                <button key={name} onClick={() => void sendExample(url)} disabled={upload.isPending}>
                                    <FileText size={18} aria-hidden />
                                    {name}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </section>
        </main>
    );
}

function title(isPending: boolean, all: number, waiting: number): string {
    if (isPending) return 'Orders';
    if (all === 0) return 'Read your first order';
    if (waiting === 0) return 'Nothing to check';
    return waiting === 1 ? '1 order to check' : `${waiting} orders to check`;
}

function Row({ document }: { document: DocumentSummary }) {
    const date = new Date(document.created_at);
    return (
        <li>
            <a href={`#/${document.id}`}>
                <strong>{document.customer_name ?? document.file_name}</strong>
                <span className="number">{document.order_number ?? (document.customer_name ? 'No order number' : (document.note ?? ''))}</span>
                <time dateTime={document.created_at}>
                    {date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </time>
                <Status status={document.status} />
            </a>
        </li>
    );
}
