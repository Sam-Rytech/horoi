// Contextual menu (long-press opens it; selection arrives as menuItemClickEvent.itemID).
// Limits: ≤10 items, label ≤32 UTF-8 bytes, itemID non-zero and unique.

import { MenuContainerProperty, MenuItemProperty } from '@evenrealities/even_hub_sdk';
import { bytes, cutBytes } from './text';

export interface MenuItem {
  id: number;
  label: string;
  locked?: boolean;
}

export const MENU_MAX_ITEMS = 10;
export const MENU_MAX_LABEL_BYTES = 32;

export function buildMenu(items: MenuItem[]): MenuContainerProperty | undefined {
  if (!items.length) return undefined;
  const seen = new Set<number>();
  const menuItems = items.slice(0, MENU_MAX_ITEMS).map((it) => {
    if (!Number.isInteger(it.id) || it.id <= 0 || seen.has(it.id)) {
      throw new Error(`menu: invalid or duplicate itemID ${it.id}`);
    }
    seen.add(it.id);
    return new MenuItemProperty({ itemID: it.id, itemName: label(it) });
  });
  return new MenuContainerProperty({ menuItems });
}

function label(it: MenuItem): string {
  if (!it.locked) return cutBytes(it.label, MENU_MAX_LABEL_BYTES);
  const suffix = ' (locked)';
  return cutBytes(it.label, MENU_MAX_LABEL_BYTES - bytes(suffix), '') + suffix;
}

/** Stable key so the screen layer knows whether the menu changed. */
export function menuKey(items: MenuItem[] | undefined): string {
  return (items ?? []).map((i) => `${i.id}:${i.label}:${i.locked ? 1 : 0}`).join('|');
}
