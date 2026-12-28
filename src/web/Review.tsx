import { ArrowLeft, Check, Plus, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { checkDraft } from '../shared/order.ts';
import { parseField } from '../shared/parse.ts';
import {
    emptyDraft,
    emptyItem,
    withoutItem,
    type DocumentDetail,
    type Draft,
    type DraftItem,
    type ItemField,
    type OrderField,
    type Sources,
} from '../shared/reading.ts';
import { useAction, useDocument } from './api.ts';
import { PdfPane, type Pick } from './PdfPane.tsx';
import { Status } from './Status.tsx';

export function Review({ id }: { id: string }) {
    const { data: document, error, refetch } = useDocument(id);

    return (
        <main className="review">
            <header>
                <a href="#/" className="back">
                    <ArrowLeft size={20} aria-hidden />
                    Orders
                </a>
                {document && <span className="file">{document.file_name}</span>}
                {document && <Status status={document.status} />}
            </header>
            {error && !document && (
                <div className="message" role="alert">
                    <p>{error.message}</p>
                    <button onClick={() => void refetch()}>Try again</button>
                </div>
            )}
            {(document?.status === 'reading' || (!document && !error)) && (
                <div className="message" role="status">
                    <h1>{document ? 'Reading the PDF' : 'Opening'}</h1>
                    <p>This can take some seconds.</p>
                </div>
            )}
            {document?.status === 'unreadable' && (
                <div className="message">
                    <h1>This PDF did not work</h1>
                    <p>{document.note}</p>
                    <a href="#/" className="button">
                        Send another file
                    </a>
                </div>
            )}
            {document?.reading && <Desk key={document.status} document={document} />}
        </main>
    );
}

const FIELDS: [OrderField, string, string?][] = [
    ['customer_name', 'Customer'],
    ['customer_email', 'Customer email'],
    ['order_number', 'Order number'],
    ['order_date', 'Order date', 'YYYY-MM-DD'],
    ['currency', 'Currency', 'USD'],
];
const CHARGES: [OrderField, string, string?][] = [
    ['shipping', 'Shipping', '0.00'],
    ['tax', 'Tax', '0.00'],
    ['total', 'Total', '0.00'],
];
const ITEM_LABELS: [ItemField, string][] = [
    ['sku', 'Product code'],
    ['description', 'Description'],
    ['quantity', 'Quantity'],
    ['unit_price', 'Unit price'],
];

const isCode = (field: string) => ['order_number', 'customer_email', 'sku'].includes(field);

function getValue(draft: Draft, key: string): string {
    const [group, index, field] = key.split('.');
    return group === 'items' ? draft.items[Number(index)]![field as ItemField] : draft[key as OrderField];
}

function setValue(draft: Draft, key: string, value: string): Draft {
    const [group, index, field] = key.split('.');
    if (group !== 'items') return { ...draft, [key]: value };
    return { ...draft, items: draft.items.map((item, i): DraftItem => (i === Number(index) ? { ...item, [field!]: value } : item)) };
}

function allKeys(draft: Draft): string[] {
    return [
        ...FIELDS.map(([field]) => field),
        ...draft.items.flatMap((_, i) => ITEM_LABELS.map(([field]) => `items.${i}.${field}`)),
        ...CHARGES.map(([field]) => field),
    ];
}

function Desk({ document }: { document: DocumentDetail }) {
    const reading = document.reading!;
    const canEdit = document.status === 'review';
    const [draft, setDraft] = useState<Draft>(document.order?.draft ?? reading.draft ?? emptyDraft());
    const [sources, setSources] = useState<Sources>(reading.sources);
    const [refused, setRefused] = useState(reading.refused);
    const [active, setActive] = useState<string | null>(canEdit ? (allKeys(draft).find((key) => !getValue(draft, key)) ?? null) : null);
    const [isRejecting, setIsRejecting] = useState(false);
    const act = useAction(document.id);

    const { order, problems } = checkDraft(draft);
    const problemCount = Object.keys(problems).length;

    const change = (key: string, value: string) => {
        setDraft(setValue(draft, key, value));
        const { [key]: _reason, ...otherReasons } = refused;
        setRefused(otherReasons);
        const { [key]: _source, ...otherSources } = sources;
        setSources(otherSources);
    };

    const pick = ({ word, cell, isExact }: Pick) => {
        if (!active) return;
        const field = active.split('.').at(-1) as OrderField | ItemField;
        const choices = isExact ? [cell] : isCode(field) ? [word] : [cell, word];
        const found = choices.map((choice) => ({ ...choice, value: parseField(field, choice.text) })).find(({ value }) => value !== null);

        if (!found) {
            setRefused({ ...refused, [active]: `"${(isCode(field) ? word : cell).text}" does not work here. Choose another text or type the value.` });
            return;
        }

        const next = setValue(draft, active, found.value!);
        const { [active]: _reason, ...others } = refused;
        setDraft(next);
        setRefused(others);
        setSources({ ...sources, [active]: found.source });

        // Without the AI there are many empty fields, so go to the next one.
        const keys = allKeys(next);
        const following = keys[keys.indexOf(active) + 1];
        if (following && !getValue(next, following)) focusField(following);
    };

    const focusField = (key: string) => {
        setActive(key);
        // On a phone, the keyboard would cover the PDF.
        if (matchMedia('(pointer: fine)').matches) window.document.getElementById(key)?.focus({ preventScroll: false });
    };

    const field = (key: string, label: string, placeholder = '') => {
        const reason = canEdit ? (refused[key] ?? (getValue(draft, key) || key === 'total' ? problems[key] : undefined)) : undefined;
        const isCorrected = document.order?.corrected.includes(key);
        return (
            <div key={key} className={`field ${key.split('.').at(-1)}${active === key ? ' is-active' : ''}`}>
                <label htmlFor={key}>{label}</label>
                <input
                    id={key}
                    value={getValue(draft, key)}
                    placeholder={canEdit ? placeholder : ''}
                    readOnly={!canEdit}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode={['quantity', 'unit_price', 'shipping', 'tax', 'total'].includes(key.split('.').at(-1)!) ? 'decimal' : undefined}
                    aria-invalid={reason !== undefined}
                    aria-describedby={reason ? `${key}-reason` : undefined}
                    onFocus={() => setActive(key)}
                    onChange={(event) => change(key, event.target.value)}
                />
                {reason && (
                    <p id={`${key}-reason`} className="reason">
                        {reason}
                    </p>
                )}
                {isCorrected && <p className="corrected">Changed by a person</p>}
            </div>
        );
    };

    return (
        <>
            <PdfPane id={document.id} pages={document.pages} marks={Object.values(sources)} active={(active && sources[active]) || null} onPick={canEdit ? pick : null} />

            <form
                className="sheet"
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    if (order) {
                        act.mutate({ action: 'approve', draft });
                        return;
                    }
                    const first = allKeys(draft).find((key) => problems[key]);
                    if (first) window.document.getElementById(first)?.focus();
                }}
            >
                <h1>{canEdit ? 'Check this order' : `Order ${draft.order_number || 'without a number'}`}</h1>
                {canEdit && (
                    <p className="hint">{document.note ?? 'Choose a field to see where its value came from. To correct it, type, or click the right value in the PDF.'}</p>
                )}
                {document.status === 'rejected' && <p className="hint">Someone rejected this order. It did not go anywhere.</p>}
                {document.order && <Delivery document={document} isPending={act.isPending} onRetry={() => act.mutate({ action: 'deliver' })} />}

                <fieldset className="fields">
                    <legend className="sr-only">Order</legend>
                    {FIELDS.map(([key, label, placeholder]) => field(key, label, placeholder))}
                </fieldset>

                <h2>Items</h2>
                <ol className="items">
                    {draft.items.map((_, i) => (
                        <li key={i}>
                            {ITEM_LABELS.map(([name, label]) => field(`items.${i}.${name}`, label))}
                            {canEdit && draft.items.length > 1 && (
                                <button
                                    type="button"
                                    className="icon"
                                    aria-label={`Remove item ${i + 1}`}
                                    onClick={() => {
                                        setDraft({ ...draft, items: draft.items.filter((_, other) => other !== i) });
                                        setSources(withoutItem(sources, i));
                                        setRefused(withoutItem(refused, i));
                                        setActive(null);
                                    }}
                                >
                                    <Trash2 size={18} aria-hidden />
                                </button>
                            )}
                        </li>
                    ))}
                </ol>
                {canEdit && (
                    <button
                        type="button"
                        className="add"
                        onClick={() => {
                            setDraft({ ...draft, items: [...draft.items, emptyItem()] });
                            setActive(`items.${draft.items.length}.sku`);
                        }}
                    >
                        <Plus size={18} aria-hidden />
                        Add an item
                    </button>
                )}

                <fieldset className="fields charges">
                    <legend className="sr-only">Amounts</legend>
                    {CHARGES.map(([key, label, placeholder]) => field(key, label, placeholder))}
                </fieldset>

                {canEdit && (
                    <footer>
                        {act.error && <p role="alert">{act.error.message}</p>}
                        {isRejecting ? (
                            <>
                                <p>Reject this order? You cannot undo it.</p>
                                <button type="button" onClick={() => setIsRejecting(false)}>
                                    Keep it
                                </button>
                                <button type="button" className="danger" disabled={act.isPending} onClick={() => act.mutate({ action: 'reject' })}>
                                    Yes, reject
                                </button>
                            </>
                        ) : (
                            <>
                                <p aria-live="polite">{order ? 'The sums are correct.' : problemCount === 1 ? '1 field needs you.' : `${problemCount} fields need you.`}</p>
                                <button type="button" onClick={() => setIsRejecting(true)}>
                                    Reject
                                </button>
                                <button className="primary" disabled={act.isPending}>
                                    {order ? <Check size={20} aria-hidden /> : null}
                                    {act.isPending ? 'Saving' : order ? 'Approve order' : 'Go to the field'}
                                </button>
                            </>
                        )}
                    </footer>
                )}
            </form>
        </>
    );
}

function Delivery({ document, isPending, onRetry }: { document: DocumentDetail; isPending: boolean; onRetry: () => void }) {
    const { delivery, delivery_message } = document.order!;
    const text = {
        off: 'Approved and saved. No other system is connected.',
        waiting: 'Approved. It is on its way to the other system.',
        delivered: 'Approved. The other system received it.',
        failed: `Approved, but not delivered. ${delivery_message ?? ''}`,
    }[delivery];

    return (
        <div className={`delivery ${delivery}`} role="status">
            <p>{text}</p>
            {delivery === 'failed' && (
                <button type="button" onClick={onRetry} disabled={isPending}>
                    <RotateCw size={18} aria-hidden />
                    Send again
                </button>
            )}
        </div>
    );
}
