import { expect, Page, test } from '@playwright/test';

const supplier = 'Kestrel & Finch Design Studio';
const wrongTotal = 'Subtotal plus tax is 2057.00, but the total says 2157.00.';

test('the demo stops a wrong total until it is corrected', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the demo' }).click();

  // The sixth invoice is still being read when the list opens.
  await expectCounts(page, { needsReview: 3, approved: 2 });

  const pdf = page.waitForResponse((response) => response.url().endsWith('kestrel-finch-220.pdf'));
  await page.getByRole('link', { name: supplier }).click();
  const answer = await pdf;
  expect(answer.status()).toBe(200);
  expect(answer.headers()['content-type']).toBe('application/pdf');
  await expect(page.getByRole('heading', { name: supplier })).toBeVisible();
  await expect(page.getByText(wrongTotal).first()).toBeVisible();
  await expect(approve(page)).toBeDisabled();
  await saveScreenshot(page);

  await page.getByLabel('Total', { exact: true }).fill('2057.00');
  await page.getByRole('button', { name: 'Save and check' }).click();
  await expect(page.getByText('Ready to approve')).toBeVisible();
  await expect(page.getByText(wrongTotal)).toHaveCount(0);
  await approve(page).click();

  await expectCounts(page, { needsReview: 2, approved: 3 });
  await tab(page, 'Approved').click();
  await expect(row(page)).toContainText('2,057.00');

  // The browser keeps what was changed.
  await page.reload();
  await expect(row(page)).toContainText('2,057.00');
  await expectCounts(page, { needsReview: 2, approved: 3 });

  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expectCounts(page, { needsReview: 3, approved: 2 });
  await expect(row(page)).toContainText('2,157.00');
});

function approve(page: Page) {
  return page.getByRole('button', { name: 'Approve', exact: true });
}

function tab(page: Page, name: string) {
  return page.getByRole('tab', { name });
}

function row(page: Page) {
  return page.getByRole('row').filter({ hasText: supplier });
}

/** One sample cannot be read, and nothing else is waiting or rejected. */
async function expectCounts(page: Page, counts: { needsReview: number; approved: number }) {
  await expect(tab(page, 'Needs review')).toContainText(`${counts.needsReview}`);
  await expect(tab(page, 'Processing')).toContainText('0');
  await expect(tab(page, 'Failed')).toContainText('1');
  await expect(tab(page, 'Approved')).toContainText(`${counts.approved}`);
  await expect(tab(page, 'Rejected')).toContainText('0');
}

/** The picture in the README: the check has found a wrong total. */
async function saveScreenshot(page: Page) {
  // The PDF viewer does not say when it has drawn the page.
  await page.waitForTimeout(5_000);
  await page.screenshot({ path: '../docs/screenshot.png' });
}
