import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const checkAccess = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

/** Clicks the middle of a text in the PDF. The text on the canvas is not in the page, so use the place of the mark. */
async function clickPdf(page: Page, x: number, y: number) {
    const paper = (await page.locator('.paper').first().boundingBox())!;
    await page.mouse.click(paper.x + paper.width * x, paper.y + paper.height * y);
}

test('a person adds an example, checks it and approves it @phone', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { name: '3 orders to check' })).toBeVisible();
    await checkAccess(page);

    await page.getByRole('button', { name: 'A simple order' }).click();
    await expect(page.getByRole('heading', { name: 'Check this order' })).toBeVisible();
    await expect(page.getByLabel('Customer', { exact: true })).toHaveValue('Lind Studio LLC');
    await page.getByLabel('Total').focus();
    await expect(page.locator('.mark.is-active')).toBeInViewport();
    await expect(page.locator('.paper canvas')).toBeVisible();
    await checkAccess(page);

    await page.getByRole('button', { name: 'Approve order' }).click();
    await expect(page.getByRole('heading', { name: 'Order PO-2041' })).toBeVisible();
    await expect(page.getByText('The other system received it.')).toBeVisible();
    await checkAccess(page);
});

test('an unclear date needs a person', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: /Osei Trading/ }).click();

    await expect(page.getByText('The PDF says "03/12/2026". This can have more than one meaning.')).toBeVisible();
    await expect(page.getByText('1 field needs you.')).toBeVisible();
    await page.getByRole('button', { name: 'Go to the field' }).click();
    await expect(page.getByLabel('Order date')).toBeFocused();
    await page.keyboard.type('2026-12-03');
    await page.getByRole('button', { name: 'Approve order' }).click();

    await expect(page.getByText('Changed by a person')).toHaveCount(1);
});

test('a wrong total stops the approval until a person corrects it', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'A total that is wrong' }).click();

    await expect(page.getByText('The items, shipping and tax add up to 450.00.')).toBeVisible();
    await page.getByLabel('Total').fill('450.00');
    await expect(page.getByText('The sums are correct.')).toBeVisible();
});

test('a text for AI systems does not change the order', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'A text for AI systems' }).click();

    await expect(page.getByLabel('Unit price')).toHaveValue('32.00');
    await expect(page.getByLabel('Total')).toHaveValue('256.00');
});

test('a click in the PDF fills in the chosen field', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'A simple order' }).click();
    const total = page.getByLabel('Total');
    await total.fill('1.00');
    await expect(page.getByText('The items, shipping and tax add up to 213.50.')).toBeVisible();

    // The total is at 550 of 612 points from the left, and at 330 of 792 from the top.
    await clickPdf(page, 535 / 612, 324 / 792);
    await expect(total).toHaveValue('213.50');
    await expect(page.locator('.mark.is-active')).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Approve order' })).toBeVisible();

    // The name of the customer is not an amount.
    await clickPdf(page, 70 / 612, 102 / 792);
    await expect(total).toHaveValue('213.50');
    await expect(page.getByText('"Lind Studio LLC" does not work here.')).toBeVisible();
});

test('a person can reject an order and remove an item', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: /Webb & Sons/ }).click();
    await page.getByRole('button', { name: 'Remove item 2' }).click();
    await expect(page.getByLabel('Product code').nth(1)).toHaveValue('DOCK-PRO');
    await expect(page.getByText('The items, shipping and tax add up to 2759.36.')).toBeVisible();

    await page.getByRole('button', { name: 'Reject' }).click();
    await page.getByRole('button', { name: 'Yes, reject' }).click();
    await expect(page.getByText('Someone rejected this order.')).toBeVisible();
    await expect(page.getByLabel('Total')).not.toBeEditable();
});

test('a file that is not a PDF gives a clear message', async ({ page }) => {
    await page.goto('./');
    await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../../package.json', import.meta.url)));
    await expect(page.getByRole('alert')).toHaveText('This file is not a PDF.');
});
