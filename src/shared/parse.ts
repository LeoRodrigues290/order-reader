import type { ItemField, OrderField } from './reading.ts';

/**
 * Turns the text of a PDF into the value of a form field. Returns null when the text is not clear,
 * because an empty field is better than a wrong one.
 */
export function parseField(field: OrderField | ItemField, text: string): string | null {
    switch (field) {
        case 'order_date':
            return parseDate(text);
        case 'currency':
            return parseCurrency(text);
        case 'shipping':
        case 'tax':
        case 'total':
        case 'unit_price':
            return parseMoney(text);
        case 'quantity':
            return parseQuantity(text);
        default:
            return text.trim() || null;
    }
}

/** Reads "$1,234.50", "1.234,50 €" and "USD 49.90". The result always has a dot and two decimals. */
export function parseMoney(text: string): string | null {
    const number = text.replace(/US\$|R\$|[$€£]|\b[A-Z]{3}\b/g, '').replace(/\s/g, '');
    const match = /^(\d{1,3}(?:([.,'])\d{3})*|\d+)(?:([.,])(\d{2}))?$/.exec(number);

    // "1.234" can be one thousand or a price with three decimals.
    if (!match || (match[2] && match[2] === match[3]) || (match[2] && !match[3])) return null;

    return `${match[1]!.replace(/\D/g, '')}.${match[4] ?? '00'}`;
}

export function parseQuantity(text: string): string | null {
    const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:[.,]0+)?(?:\s*[a-z]{1,8}\.?)?$/i.exec(text.trim());
    const quantity = Number(match?.[1]?.replace(/,/g, ''));

    return match && quantity > 0 ? String(quantity) : null;
}

const CURRENCY_SIGNS: [RegExp, string][] = [
    [/R\$|\bBRL\b/i, 'BRL'],
    [/€|\bEUR\b/i, 'EUR'],
    [/£|\bGBP\b/i, 'GBP'],
    // The last one, because "R$" also has a "$".
    [/\$|\bUSD\b/i, 'USD'],
];

export function parseCurrency(text: string): string | null {
    // "CA$" and "A$" are other currencies.
    if (/\b(?:CA|AU|NZ|HK|SG|MX|A|C)\$/i.test(text)) return null;

    return CURRENCY_SIGNS.find(([sign]) => sign.test(text))?.[1] ?? null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseDate(text: string): string | null {
    const value = text.trim().replace(/,/g, ' ').replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1').replace(/\s+/g, ' ');
    let match: RegExpExecArray | null;

    if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value))) return isoDate(match[1]!, match[2]!, match[3]!);
    if ((match = /^([a-z]{3,9})\.? (\d{1,2}) (\d{4})$/i.exec(value))) return isoDate(match[3]!, month(match[1]!), match[2]!);
    if ((match = /^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4})$/i.exec(value))) return isoDate(match[3]!, month(match[2]!), match[1]!);

    if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(value))) {
        const [first, second, year] = [Number(match[1]), Number(match[2]), match[3]!];
        if (first === second || second > 12) return isoDate(year, first, second);
        if (first > 12) return isoDate(year, second, first);
        // 03/04/2026 is March 4 or April 3.
    }

    return null;
}

function month(name: string): number {
    return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}

function isoDate(year: string, month: string | number, day: string | number): string | null {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const date = new Date(`${iso}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}
