import '@fontsource-variable/schibsted-grotesk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { config } from 'zod';
import { Inbox } from './Inbox.tsx';
import { Review } from './Review.tsx';
import './style.css';

// The security policy of the page does not allow code from text, so zod must not try it.
config({ jitless: true });

/** The address is "#/<id>" for a document and "#/" for the list. */
function useDocumentId(): string {
    const read = () => window.location.hash.replace(/^#\/?/, '');
    const [id, setId] = useState(read);

    useEffect(() => {
        const update = () => {
            setId(read());
            window.scrollTo(0, 0);
        };
        window.addEventListener('hashchange', update);
        return () => window.removeEventListener('hashchange', update);
    }, []);

    return id;
}

function App() {
    const id = useDocumentId();
    return id ? <Review key={id} id={id} /> : <Inbox />;
}

const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <QueryClientProvider client={client}>
            <App />
        </QueryClientProvider>
    </StrictMode>,
);
