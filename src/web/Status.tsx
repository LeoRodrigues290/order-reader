import { Ban, Check, CircleAlert, LoaderCircle, PenLine } from 'lucide-react';
import type { DocumentStatus } from '../shared/reading.ts';

const STATUS = {
    reading: ['Reading', LoaderCircle],
    review: ['To check', PenLine],
    approved: ['Approved', Check],
    rejected: ['Rejected', Ban],
    unreadable: ['Not readable', CircleAlert],
} as const;

export function Status({ status }: { status: DocumentStatus }) {
    const [label, Icon] = STATUS[status];
    return (
        <span className={`status is-${status}`}>
            <Icon size={15} strokeWidth={2.2} aria-hidden />
            {label}
        </span>
    );
}
