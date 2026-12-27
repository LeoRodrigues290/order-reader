import { expect, test } from 'vitest';
import { parseField } from '../../src/shared/parse.ts';

test.each([
    ['$1,234.50', '1234.50'],
    ['1.234,50 €', '1234.50'],
    ['USD 49.90', '49.90'],
    ['R$ 12,00', '12.00'],
    ['1 234,50', '1234.50'],
    ["1'234.50", '1234.50'],
    ['300', '300.00'],
    ['0.00', '0.00'],
    // One thousand, or a price with three decimals.
    ['1.234', null],
    ['1,234', null],
    ['1.234.50', null],
    ['-5.00', null],
    ['12.5', null],
    ['free', null],
    ['', null],
])('reads the amount %j as %j', (text, value) => expect(parseField('total', text)).toBe(value));

test.each([
    ['2026-12-14', '2026-12-14'],
    ['December 14, 2026', '2026-12-14'],
    ['Dec 1st, 2026', '2026-12-01'],
    ['14 December 2026', '2026-12-14'],
    ['12/18/2026', '2026-12-18'],
    ['18.12.2026', '2026-12-18'],
    ['05/05/2026', '2026-05-05'],
    // March 12 or December 3.
    ['03/12/2026', null],
    ['2026-02-30', null],
    ['Mai 3 2026', null],
    ['tomorrow', null],
])('reads the date %j as %j', (text, value) => expect(parseField('order_date', text)).toBe(value));

test.each([
    ['4 pcs', '4'],
    ['1,000', '1000'],
    ['12.00', '12'],
    ['2.5', null],
    ['0', null],
    ['-3', null],
])('reads the quantity %j as %j', (text, value) => expect(parseField('quantity', text)).toBe(value));

test.each([
    ['$49.90', 'USD'],
    ['R$ 10,00', 'BRL'],
    ['EUR', 'EUR'],
    ['Total GBP', 'GBP'],
    ['CA$ 10.00', null],
    ['49.90', null],
])('reads the currency in %j as %j', (text, value) => expect(parseField('currency', text)).toBe(value));
