import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const baseURL = process.env.RETROCKS_TEST_URL ?? 'http://127.0.0.1:3002';

test('Public pages align the landing content and frost the sticky navigation', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });

  await t.test('Both landing panels line up with the footer', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    for (const width of [1440, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });

      for (const tool of ['Retro', 'Poker']) {
        await page.getByRole('tab', { name: tool, exact: true }).click();
        const panel = await page.getByRole('tabpanel', { name: tool }).boundingBox();
        const footer = await page.locator('[data-app-footer] > div').boundingBox();
        assert.ok(panel && footer, `${tool} panel and footer are visible at ${width}px`);
        assert.equal(panel.x, footer.x);
        assert.equal(panel.width, footer.width);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      }
    }
  });

  for (const route of ['/', '/retro', '/pointing-poker']) {
    await t.test(`${route} blurs the space around the island while scrolling`, async () => {
      await page.setViewportSize({ width: 1440, height: 380 });
      await page.goto(route);
      await page.evaluate(() => window.scrollTo(0, 250));
      await page.waitForFunction(() => window.scrollY > 0);

      const header = page.locator('.home-masthead');
      const layout = await header.evaluate((el) => {
        const frost = getComputedStyle(el, '::before');
        const link = el.querySelector('nav a');
        const { x, y, width, height } = link.getBoundingClientRect();

        return {
          top: el.getBoundingClientRect().top,
          blur: frost.backdropFilter,
          mask: frost.maskImage,
          bottom: parseFloat(frost.bottom),
          pointerEvents: frost.pointerEvents,
          linkReachable: link.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
        };
      });
      assert.equal(layout.top, 0);
      assert.match(layout.blur, /^blur\(/);
      assert.match(layout.mask, /^linear-gradient\(/);
      assert.ok(layout.bottom < 0, 'The blur extends below the header');
      assert.equal(layout.pointerEvents, 'none');
      assert.ok(layout.linkReachable);

      await page.emulateMedia({ forcedColors: 'active' });
      try {
        assert.equal(await header.evaluate((el) => getComputedStyle(el, '::before').content), 'none');
      } finally {
        await page.emulateMedia({ forcedColors: 'none' });
      }
    });
  }
});
