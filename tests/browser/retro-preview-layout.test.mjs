import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

test('Retro previews stack column content without overlap or clipping', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });

  for (const route of ['/', '/retro']) {
    await t.test(route, async () => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route);
      const columns = page.locator('.retro-board-preview [data-column-accent]');
      await columns.last().waitFor();
      assert.equal(await columns.count(), 3);

      for (const width of [1440, 768, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await columns.evaluateAll((elements) =>
          elements.map((column) => ({
            title: column.querySelector('h3').textContent.trim(),
            overflow: column.scrollWidth - column.clientWidth,
            rows: Array.from(column.children, (child) => {
              const { top, bottom } = child.getBoundingClientRect();
              return { top, bottom };
            }),
          })),
        );

        for (const { title, overflow, rows } of layout) {
          assert.ok(overflow <= 1, `${title} overflows by ${overflow}px at ${width}px`);
          for (let index = 1; index < rows.length; index += 1) {
            assert.ok(rows[index].top >= rows[index - 1].bottom, `${title} rows do not overlap at ${width}px`);
          }
        }
      }
    });
  }
});
