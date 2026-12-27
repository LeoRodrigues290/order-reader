import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import PDFDocument from 'pdfkit';
import { samples, type Sample } from './orders.ts';

/** Writes the PDF of each sample. Run it again after a change in orders.ts: node samples/make.ts */
const LEFT = 56;
const RIGHT = 556;

async function make(sample: Sample): Promise<void> {
    // A fixed date, so the same sample always gives the same file.
    const pdf = new PDFDocument({ size: 'LETTER', margin: LEFT, info: { Title: sample.title, CreationDate: new Date('2026-12-27T00:00:00Z') } });
    const done = finished(pdf.pipe(createWriteStream(new URL(`${sample.file}.pdf`, import.meta.url))));

    pdf.font('Helvetica-Bold').fontSize(20).text(sample.title, LEFT, 56);
    pdf.fontSize(12).text(sample.buyer[0]!, LEFT, 96);
    pdf.font('Helvetica').fontSize(10);
    sample.buyer.slice(1).forEach((line, i) => pdf.text(line, LEFT, 114 + i * 14));

    sample.details.forEach(([label, value], i) => {
        pdf.fillColor('#555').text(label, 350, 96 + i * 16, { lineBreak: false });
        pdf.fillColor('#000').text(value, 456, 96 + i * 16, { lineBreak: false });
    });

    pdf.fillColor('#555').text('Supplier', LEFT, 172).fillColor('#000');
    sample.seller.forEach((line, i) => pdf.text(line, LEFT, 188 + i * 14));

    let y = 256;
    if (sample.layout === 'table') y = table(pdf, sample, y);
    for (const note of sample.notes) {
        pdf.text(note, LEFT, y, { width: RIGHT - LEFT });
        y = pdf.y + 8;
    }

    pdf.end();
    await done;
}

function table(pdf: PDFKit.PDFDocument, { columns, rows, totals }: Sample, top: number): number {
    const text = columns.findIndex((name) => /description|item$|product|details/i.test(name));
    const narrow = (RIGHT - LEFT - 170) / (columns.length - 1);
    const starts = columns.map((_, i) => LEFT + i * narrow + (i > text ? 170 - narrow : 0));
    let y = top;

    const row = (cells: string[], font: string) => {
        pdf.font(font);
        cells.forEach((cell, i) => pdf.text(cell, starts[i]!, y, { width: i === text ? 162 : narrow - 6, align: i > text ? 'right' : 'left', lineBreak: false }));
        y += 20;
    };
    const header = () => {
        row(columns, 'Helvetica-Bold');
        pdf.moveTo(LEFT, y - 6).lineTo(RIGHT, y - 6).strokeColor('#999').stroke();
    };

    header();
    for (const cells of rows) {
        if (y > 700) {
            pdf.addPage();
            y = 56;
            header();
        }
        row(cells, 'Helvetica');
    }

    pdf.moveTo(LEFT, y - 4).lineTo(RIGHT, y - 4).stroke();
    y += 4;
    for (const [label, value] of totals) {
        pdf.font(label === totals.at(-1)![0] ? 'Helvetica-Bold' : 'Helvetica');
        pdf.text(label, 350, y, { lineBreak: false });
        pdf.text(value, RIGHT - 106, y, { width: 100, align: 'right', lineBreak: false });
        y += 18;
    }

    pdf.font('Helvetica');
    return y + 20;
}

await Promise.all(samples.map(make));
