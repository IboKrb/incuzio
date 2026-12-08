// Gruppieren und Auflösen mit kurzer Rückmeldung – für die Knöpfe und die Tastenkürzel.
import { i18n } from '../i18n/index.ts';
import { toast } from '../ui.tsx';
import { groupSelection, ungroupSelection } from './store.ts';

export function groupWithNotice() {
  const res = groupSelection();
  if (!res) return;
  if (!res.extra) {
    toast(i18n.t('board:group.created'), 'ok', 3200);
    return;
  }
  toast(i18n.t('board:group.createdExtra', { count: res.extra }), 'info', 6000);
}

export function ungroupWithNotice() {
  const n = ungroupSelection();
  if (n) toast(i18n.t('board:group.ungrouped', { count: n }), 'ok');
}
