import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DocumentDetail, DocumentSummary, Draft } from '../shared/reading.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
        response = await fetch(`/api/documents${path}`, init);
    } catch {
        throw new Error('Could not reach the server. Check your connection.');
    }

    const data = (await response.json().catch(() => null)) as T | { message?: string } | null;
    if (!response.ok) throw new Error((data as { message?: string } | null)?.message ?? 'The server had a problem. Try again in a moment.');
    return data as T;
}

/** The worker is still busy with it, so the page must ask again. */
const isMoving = (document: DocumentSummary | DocumentDetail) =>
    document.status === 'reading' || ('order' in document && document.order?.delivery === 'waiting');

export function useDocuments() {
    return useQuery({
        queryKey: ['documents'],
        queryFn: () => request<DocumentSummary[]>(''),
        refetchInterval: ({ state }) => (state.data?.some(isMoving) ? 1000 : 15_000),
    });
}

export function useDocument(id: string) {
    return useQuery({
        queryKey: ['documents', id],
        queryFn: () => request<DocumentDetail>(`/${id}`),
        refetchInterval: ({ state }) => (state.data && isMoving(state.data) ? 1000 : false),
    });
}

export function useUpload() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (file: File) => {
            const body = new FormData();
            body.append('file', file);
            return request<{ id: string; is_new: boolean }>('', { method: 'POST', body });
        },
        onSettled: () => client.invalidateQueries({ queryKey: ['documents'] }),
    });
}

export type Action = { action: 'approve'; draft: Draft } | { action: 'reject' | 'deliver' };

export function useAction(id: string) {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (change: Action) =>
            request<DocumentDetail>(`/${id}/${change.action}`, {
                method: 'POST',
                ...('draft' in change && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change.draft) }),
            }),
        onSuccess: (document) => {
            client.setQueryData(['documents', id], document);
            void client.invalidateQueries({ queryKey: ['documents'], exact: true });
        },
    });
}

export async function fetchFile(id: string): Promise<ArrayBuffer> {
    const response = await fetch(`/api/documents/${id}/file`);
    if (!response.ok) throw new Error('The PDF did not open.');
    return response.arrayBuffer();
}
