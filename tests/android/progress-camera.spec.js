import { test, expect, _android as android } from '@playwright/test';
import { makeUser, uniqueName, adminClient } from '../integration/helpers.js';
import { signIn, tab } from '../e2e/helpers.js';
import { execFileSync } from 'node:child_process';
const PKG = 'com.roguelineage.rattracker';
const adb = args => execFileSync('adb', ['shell', ...args], { encoding: 'utf8', timeout: 10000 });
function nodes() {
  adb(['uiautomator', 'dump', '/sdcard/progress-test.xml']);
  const xml = adb(['cat', '/sdcard/progress-test.xml']);
  return [...xml.matchAll(/<node\b([^>]+)>/g)].map(match => Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}
function tap(pattern) {
  const node = nodes().find(node => node.clickable === 'true' && node.enabled === 'true'
    && pattern.test([node['content-desc'], node.text, node['resource-id']].join(' ')));
  if (!node) return false;
  const bounds = [...node.bounds.matchAll(/\d+/g)].map(match => Number(match[0]));
  adb(['input', 'tap', String(Math.round((bounds[0] + bounds[2]) / 2)), String(Math.round((bounds[1] + bounds[3]) / 2))]); return true;
}
test('native camera returns a progress picture, posts to friends and removes only the test photo', async () => {
  test.setTimeout(120000);
  const [device] = await android.devices(); if (!device) throw new Error('No Android device');
  const user = await makeUser(uniqueName('pic'));
  try {
    execFileSync('adb', ['reverse', 'tcp:54321', 'tcp:54321']);
    await device.shell(`am force-stop ${PKG}`);
    await device.shell(`pm clear ${PKG}`);
    await device.shell(`pm grant ${PKG} android.permission.CAMERA`);
    await device.shell(`am start -W -n ${PKG}/.MainActivity`);
    const page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
    await expect(page.locator('#page-today h1')).toHaveText('Today', { timeout: 30000 }); await page.locator('#loadingScreen').waitFor({ state: 'detached' });
    expect(await page.evaluate(() => window.GYM_CLOUD_CONFIG?.url)).toBe('http://localhost:54321');
    await signIn(page, user, { settings:false });
    await tab(page, 'stats');
    await page.locator('[data-stats-tab=progress]').click();
    await page.locator('[data-add-progress]').click(); await page.locator('[data-progress-camera]').click();
    const shutter = /\bshutter(?:_button)?\b|capture_button|^Take (?:a )?(?:photo|picture)\b/i;
    try {
      await expect.poll(() => {
        if (tap(/No thanks|Not now|Skip/i)) return false;
        return tap(shutter);
      }, { timeout: 30000 }).toBe(true);
      await expect.poll(() => tap(/done_button|review_done|Done|Accept photo|Use photo|btn_done|button_done/i), { timeout: 20000 }).toBe(true);
    } catch (error) {
      await test.info().attach('camera screen', { body:await device.screenshot(), contentType:'image/png' });
      await test.info().attach('camera controls', { body:JSON.stringify(nodes().map(node =>
        [node.package, node['content-desc'], node['resource-id'], node.text])), contentType:'application/json' });
      throw error;
    }
    await expect(page.locator('[data-progress-preview] img')).toBeVisible({ timeout: 30000 });
    const picture = await page.locator('[data-progress-preview] img').getAttribute('src'); expect(picture).toMatch(/^data:image\/jpeg;base64,/); expect(picture.length).toBeLessThanOrEqual(240000);
    await page.locator('.progress-editor [name=caption]').fill('Synthetic emulator camera');
    await page.locator('.sheet-backdrop.open').getByRole('button', { name: 'Post picture', exact: true }).click();
    await expect(page.locator('.progress-post')).toContainText('Synthetic emulator camera', { timeout: 15000 });
    expect((await user.client.from('progress_photos').select('id')).data).toHaveLength(1);
    await page.locator('[data-open-progress]').click();
    await page.getByRole('button', { name:'Delete picture', exact:true }).click();
    await page.getByRole('button', { name:'Delete', exact:true }).click();
    await expect(page.locator('.progress-post')).toHaveCount(0);
    expect((await user.client.from('progress_photos').select('id')).data).toEqual([]);
  } finally { await adminClient().auth.admin.deleteUser(user.id); await device.close(); }
});
