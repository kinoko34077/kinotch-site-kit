import test from 'node:test';
import assert from 'node:assert/strict';
import { createSiteController } from '../index.mjs';
const input = { id: 'test', name: 'Test' };
test('terminal disposal rejects reentrant mounting and updates from host cleanup', () => {
  const ctl = createSiteController(input);
  const host = {};
  let mountCount = 0, cleanupCount = 0;
  const adapter = { mount() {
    mountCount++;
    return { update() {}, dispose() {
      cleanupCount++;
      assert.throws(() => ctl.mount(host, adapter), /disposed/);
      assert.throws(() => ctl.subscribe(() => {}), /disposed/);
      assert.throws(() => ctl.update(input), /disposed/);
      ctl.dispose();
    }};
  }};
  ctl.mount(host, adapter);
  ctl.dispose();
  assert.equal(ctl.isDisposed, true);
  assert.equal(ctl.isMounted, false);
  assert.equal(mountCount, 1);
  assert.equal(cleanupCount, 1);
  ctl.dispose();
  assert.equal(cleanupCount, 1);
});
