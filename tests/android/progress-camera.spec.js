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
    && [node['content-desc'], node.text, node['resource-id']?.split('/').at(-1)].some(value => pattern.test(value || '')));
  if (!node) return false;
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(match => Number(match[0]));
  if (right <= left || bottom <= top) return false;
  adb(['input', 'tap', String(Math.round((left + right) / 2)), String(Math.round((top + bottom) / 2))]);
  return { package: node.package, control: node['resource-id'] || node['content-desc'] || node.text };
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
    await device.shell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    await device.shell(`am start -W -n ${PKG}/.MainActivity`);
    const page = await (await device.webView({ pkg: PKG }, { timeout: 60000 })).page();
    await expect(page.locator('#page-today h1')).toHaveText('Today', { timeout: 30000 }); await page.locator('#loadingScreen').waitFor({ state: 'detached' });
    expect(await page.evaluate(() => window.GYM_CLOUD_CONFIG?.url)).toBe('http://localhost:54321');
    await signIn(page, user, { settings:false });
    await tab(page, 'stats');
    await page.locator('[data-stats-tab=progress]').click();
    await page.evaluate(() => {
      const bridge = window.Capacitor;
      window.cameraCheck = 'ready';
      if (!bridge.isPluginAvailable('ProgressPhoto')) throw new Error('ProgressPhoto plugin is missing');
      const original = bridge.nativePromise;
      bridge.nativePromise = function (plugin, method, args) {
        const promise = original.call(this, plugin, method, args);
        if (plugin === 'ProgressPhoto' && method === 'takePicture') {
          window.cameraCheck = 'waiting for Android';
          promise.then(
            value => { window.cameraCheck = 'returned ' + (value.dataUrl?.length || 0) + ' bytes'; },
            error => { window.cameraCheck = error.message; },
          );
        }
        return promise;
      };
    });
    await page.locator('[data-add-progress]').click();
    await page.locator('[data-progress-camera]').click();
    const actions = [];
    const preview = page.locator('[data-progress-preview] img');
    try {
      await expect.poll(() => {
        if (tap(/^(No thanks|Not now|Skip)$/i)) return false;
        const captured = tap(/^(shutter(?:_button)?|capture_button|Take (?:a )?(?:photo|picture))$/i);
        if (captured) actions.push(captured);
        return Boolean(captured);
      }, { timeout: 30000 }).toBe(true);
      await expect.poll(async () => {
        if (await preview.isVisible()) return true;
        const accepted = tap(/^(done_button|review_done|Done|Accept photo|Use photo|btn_done|button_done|OK)$/i);
        if (accepted) actions.push(accepted);
        return Boolean(accepted);
      }, { timeout: 20000 }).toBe(true);
      await expect(preview).toBeVisible({ timeout: 30000 });
    } catch (error) {
      await test.info().attach('camera screen', { body:await device.screenshot(), contentType:'image/png' });
      await test.info().attach('camera controls', { body:JSON.stringify({
        actions, bridge:await page.evaluate(() => window.cameraCheck),
        screen:nodes().map(node => [node.package, node['content-desc'], node['resource-id'], node.text]),
      }), contentType:'application/json' });
      throw error;
    }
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
