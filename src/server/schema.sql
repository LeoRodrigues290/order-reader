-- Safe to run each time that the service starts.
CREATE TABLE IF NOT EXISTS documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name text NOT NULL,
    -- The same file is saved only once.
    sha256 text NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'review', 'approved', 'rejected', 'unreadable')),
    -- What a person must know about the reading, for example that the AI is off.
    note text,
    pages jsonb NOT NULL DEFAULT '[]',
    reading jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz
);

CREATE TABLE IF NOT EXISTS orders (
    document_id uuid PRIMARY KEY REFERENCES documents (id),
    customer_email text NOT NULL,
    order_number text NOT NULL,
    data jsonb NOT NULL,
    -- The form as the person approved it.
    draft jsonb NOT NULL,
    -- The fields that a person changed or filled in.
    corrected text[] NOT NULL,
    delivery text NOT NULL CHECK (delivery IN ('off', 'waiting', 'delivered', 'failed')),
    delivery_message text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Two customers can use the same number, but one customer cannot use it twice.
CREATE UNIQUE INDEX IF NOT EXISTS orders_customer_number ON orders (lower(customer_email), order_number);
