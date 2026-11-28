import { logEvent } from './eventStore.js';

const KNOWN_COUPON_EXTENSIONS = {
  bmnlcjabgnpnenekpadlanbbkooimhnj: 'Honey',
};

const COUPON_NAME = /honey|coupon|capital one shopping|retailmenot|rakuten|karma|cash ?back/i;

export function describeExtension(ext) {
  return {
    id: ext.id,
    name: ext.name,
    version: ext.version,
    enabled: ext.enabled,
    installType: ext.installType,
    permissions: ext.permissions || [],
    hostPermissions: ext.hostPermissions || [],
    couponLike: Boolean(KNOWN_COUPON_EXTENSIONS[ext.id]) || COUPON_NAME.test(ext.name),
  };
}

export async function extensionSnapshot() {
  const all = await chrome.management.getAll();
  return all
    .filter((ext) => ext.type === 'extension' && ext.id !== chrome.runtime.id)
    .map(describeExtension);
}

export async function enabledCouponExtensions() {
  return (await extensionSnapshot()).filter((ext) => ext.enabled && ext.couponLike);
}

export function watchExtensions(onChange) {
  const report = (type) => (ext) => {
    const event = describeExtension(ext);
    logEvent(type, event);
    onChange?.(type, event);
  };
  chrome.management.onEnabled.addListener(report('extension-enabled'));
  chrome.management.onDisabled.addListener(report('extension-disabled'));
  chrome.management.onInstalled.addListener(report('extension-installed'));
  chrome.management.onUninstalled.addListener((id) => {
    logEvent('extension-uninstalled', { id });
    onChange?.('extension-uninstalled', { id });
  });
}
