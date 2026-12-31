import { expect, Page, test } from '@playwright/test';

const supplier = 'Kestrel & Finch Design Studio';
const nextSupplier = 'Tallow Street Kitchen';

test('the demo leads from a wrong total to the next invoice', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the demo' }).click();

  // One of the samples is still being read when the list opens.
  await expectWaiting(page, '4 invoices waiting, 3 with problems');

  const pdf = page.waitForResponse((response) => isPdfOf(response.url(), 'kestrel-finch-220'));
  await page.getByRole('link', { name: 'Review next' }).click();
  const answer = await pdf;
  expect(answer.status()).toBe(200);
  expect(answer.headers()['content-type']).toBe('application/pdf');
  await expect(page.getByRole('heading', { name: supplier })).toBeVisible();
  await expect(page.getByText('1 of 4', { exact: true })).toBeVisible();

  const totals = page.locator('app-review-totals');
  await expect(totals.getByRole('heading', { name: "Total doesn't add up" })).toBeVisible();
  await expect(totals.getByText('Adds up to 2,057.00')).toBeVisible();
  await expect(totals.getByText('Difference 100.00')).toBeVisible();
  await expect(approve(page)).toBeDisabled();
  await saveScreenshot(page);

  // What stands beside Approve leads to the field.
  await page.getByRole('button', { name: 'Fix the total first' }).click();
  const total = page.getByLabel('Total on the invoice', { exact: true });
  await expect(total).toBeFocused();
  await total.fill('2057.00');
  await page.getByRole('button', { name: 'Save and check', exact: true }).click();
  await expect(totals.getByRole('heading')).toHaveCount(0);
  await expect(page.getByLabel('Total', { exact: true })).toHaveValue('2057.00');
  await approve(page).click();

  await expect(page.getByRole('heading', { name: 'Invoice approved' })).toBeVisible();
  await expect(page.getByText('3 still waiting', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Next: ${nextSupplier}` }).click();
  await expect(page.getByRole('heading', { name: nextSupplier })).toBeVisible();
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'All invoices' }).click();
  await expectWaiting(page, '3 invoices waiting, 2 with problems');
  await expect(row(page)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Approved' }).click();
  await expect(row(page)).toContainText('2,057.00');

  // The browser keeps what was changed.
  await page.reload();
  await expect(row(page)).toContainText('2,057.00');

  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expectWaiting(page, '4 invoices waiting, 3 with problems');
  await expect(row(page)).toContainText('2,157.00');
});

function approve(page: Page) {
  return page.getByRole('button', { name: 'Approve', exact: true });
}

function row(page: Page) {
  return page.getByRole('listitem').filter({ hasText: supplier });
}

async function expectWaiting(page: Page, sentence: string) {
  await expect(page.getByRole('heading', { name: sentence, exact: true })).toBeVisible();
}

/** Behind the # stands how the viewer shows it. */
function isPdfOf(address: string, id: string) {
  return new URL(address).pathname.endsWith(`/${id}.pdf`);
}

/** The picture in the README: the check has found a wrong total. */
async function saveScreenshot(page: Page) {
  // The PDF viewer does not say when it has drawn the page.
  await page.waitForTimeout(5_000);
  await page.screenshot({ path: '../docs/screenshot.png' });
}
