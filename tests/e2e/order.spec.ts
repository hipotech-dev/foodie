import { expect, test } from '@playwright/test';

test('order two meals, edit one, check out and verify the stored order', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null;

  await page.goto('/');
  await page.getByLabel('Deliver to').selectOption('Central');
  await shot('1-home');
  await page.getByRole('link', { name: 'See the full menu' }).click();
  await expect(page.getByRole('heading', { name: 'Menu' })).toBeVisible();
  await page.waitForTimeout(500);
  await shot('2-menu');
  await page.getByRole('link', { name: 'Customise Charcoal Chicken' }).click();
  await page.getByText('Half Plate').click();
  await shot('3-plate');
  await page.getByRole('link', { name: /^Customise/ }).click();
  await page.getByRole('button', { name: 'More Rice' }).click();
  await page.getByRole('button', { name: 'More Chips' }).click();
  await page.getByRole('button', { name: 'More Salad' }).click();
  await page.getByRole('tab', { name: 'Drinks' }).click();
  await page.getByRole('button', { name: 'More Soda' }).click();
  await page.getByRole('tab', { name: 'Sauces' }).click();
  await page.getByRole('button', { name: 'More Chilli' }).click();
  await expect(page.getByRole('group', { name: /Your plate/ })).toHaveAttribute('aria-label', /Rice, Chips, Salad, Soda, Chilli/);
  await page.waitForTimeout(900);
  await shot('4-customise');
  await page.getByRole('button', { name: /^Pack it/ }).click();
  await page.waitForTimeout(2900);
  await shot('5-packing');
  await expect(page.getByText('Added to your bag')).toBeVisible({ timeout: 10_000 });
  await shot('6-added');

  // Edit: existing choices are preserved.
  await page.getByRole('link', { name: 'Edit meal' }).click();
  await page.getByRole('button', { name: 'More meals' }).click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText('Total (2×)')).toBeVisible();

  // A second, different meal does not overwrite the first; the bag survives a refresh.
  await page.getByRole('link', { name: 'Continue shopping' }).click();
  await page.getByRole('link', { name: 'Customise Beef Pilau' }).click();
  await page.getByText('Quarter Plate').click();
  await page.getByRole('link', { name: /^Customise/ }).click();
  await page.getByRole('button', { name: 'More Vegetables' }).click();
  await page.getByRole('button', { name: /^Pack it/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.goto('/bag');
  await page.reload();
  await expect(page.locator('article')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Proceed to checkout' })).toBeVisible();
  await shot('7-bag');
  await page.getByRole('link', { name: 'Proceed to checkout' }).click();
  await page.getByLabel('Name').fill('Amina Test');
  await page.getByLabel('Phone number').fill('0700 000 000');
  await page.getByLabel('Delivery address').fill('12 Example Street');
  await shot('8-checkout');
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/orders') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Place order' }).click();
  const { data } = await (await response).json();
  await expect(page.getByText(data.order.number)).toBeVisible();
  await shot('9-order');

  const stored = (await (await request.get(`/api/v1/orders/${data.order.id}`, { headers: { 'x-order-token': data.token } })).json()).data;
  const lines = stored.items.map((i: any) => [i.productName, i.portionName, i.quantity, i.choices.map((c: any) => c.name).sort().join()]).sort();
  expect(lines).toEqual([['Beef Pilau', 'Quarter Plate', 1, 'Vegetables'], ['Charcoal Chicken', 'Half Plate', 2, 'Chilli,Chips,Rice,Salad,Soda']]);
  // Half plate 560, third side +120, soda 80, included sauce 0 = 760 x 2; pilau quarter 300; delivery 150.
  expect(stored.total).toBe(76000 * 2 + 30000 + 15000);
  expect(stored.paymentStatus).toBe('unpaid');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await shot('10-desktop-home');
  await page.goto('/meal/1');
  await page.getByText('Whole Plate').click();
  await page.getByRole('link', { name: /^Customise/ }).click();
  await page.getByRole('button', { name: 'More Rice' }).click();
  await page.waitForTimeout(900);
  await shot('11-desktop-customise');
  await page.goto('/admin');
  await page.getByLabel('Email').fill('admin@example.com');
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(data.order.number)).toBeVisible();
  await page.locator('article').filter({ hasText: data.order.number }).getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('button', { name: 'Mark confirmed' }).click();
  await page.getByRole('button', { name: 'Mark preparing' }).click();
  await expect(page.getByRole('heading', { name: `${data.order.number} · Preparing` })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm payment received' }).click();
  await expect(page.getByRole('heading', { name: 'Record a refund' })).toBeVisible();
  await page.getByLabel('Refund amount').fill('100');
  await page.getByLabel('Refund reason').fill('Missing drink');
  await page.getByRole('button', { name: 'Record refund' }).click();
  await expect(page.getByText(/Refund .*Missing drink/)).toBeVisible();
  await shot('13-admin-order');

  // Every admin tab renders against the real API.
  for (const [tab, proof] of [['Overview', 'Best sellers'], ['Kitchen', data.order.number], ['Stock', 'Recent movements'], ['Reports', 'Payment methods'], ['Team', 'Add a team account'], ['Settings', 'Opening hours']]) {
    await page.getByRole('navigation').getByRole('button', { name: tab, exact: true }).click();
    await expect(page.getByText(proof, { exact: false }).first()).toBeVisible();
    await shot(`14-admin-${tab}`);
  }
  // The same tabs must fit a phone without sideways scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const tab of ['Orders', 'Overview', 'Kitchen', 'Meals', 'Add-ons', 'Stock', 'Delivery', 'Reports', 'Team', 'Settings']) {
    await page.getByRole('navigation').getByRole('button', { name: tab, exact: true }).click();
    await page.waitForTimeout(500);
    await shot(`18-phone-${tab}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), tab).toBeLessThanOrEqual(0);
  }
  const csvLink = await page.request.get('/api/v1/admin/reports/export.csv');
  expect(csvLink.ok()).toBe(true);
  expect(await csvLink.text()).toContain('"Period","Orders"');
  await page.getByLabel('Offer pickup').check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Meals' }).click();
  await expect(page.getByText('Plate sizes').or(page.getByText('Configure sizes'))).toBeVisible();
  await shot('12-admin');
  expect(errors).toEqual([]);
});

test('a customer registers, orders for pickup, tracks, cancels and reorders', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }) : null;

  await page.goto('/account');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Name').fill('Baraka Test');
  await page.getByLabel('Email').fill(`baraka${Date.now()}@example.com`);
  await page.getByLabel(/^Password/).fill('a-long-password-1');
  await page.locator('form').getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Baraka' })).toBeVisible();
  await shot('15-account');

  await page.goto('/menu');
  await page.getByRole('link', { name: 'Customise Beef Pilau' }).click();
  await page.getByText('Quarter Plate').click();
  await page.getByRole('link', { name: /^Customise/ }).click();
  await page.getByRole('button', { name: 'More Vegetables' }).click();
  await page.getByRole('button', { name: /^Pack it/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'I will collect' }).click();
  await page.getByLabel('Phone number').fill('0700 111 222');
  await shot('16-checkout-pickup');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('button', { name: /Cancel order/ })).toBeVisible();
  await shot('17-tracking');
  await page.getByRole('button', { name: /Cancel order/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByText('Cancelled').first()).toBeVisible();
  await page.getByRole('button', { name: 'Order these again' }).click();
  await expect(page.locator('article')).toHaveCount(1);
  expect(errors).toEqual([]);
});
