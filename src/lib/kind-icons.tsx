// Symbole der Element-Arten aus der Team-Struktur (shared/structure.ts → KIND_ICONS).
import {
  AppWindow, BookOpen, Boxes, Bug, Cog, Database, FileText, Flag, Image, Lightbulb, Map, Monitor, Package, Plug, Scale,
  Server, ShieldAlert, Star, Target, TriangleAlert, User, Users, Workflow, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { KindIcon as KindIconName } from '../../shared/structure.ts';
import { i18n } from '../i18n/index.ts';

export const KIND_ICON: Record<KindIconName, LucideIcon> = {
  app: AppWindow, module: Boxes, api: Plug, database: Database, flow: Workflow, decision: Scale, goal: Target, term: BookOpen,
  hint: TriangleAlert, mechanic: Cog, level: Map, character: User, asset: Image, quest: Flag, package: Package, risk: ShieldAlert,
  people: Users, idea: Lightbulb, doc: FileText, bug: Bug, service: Server, screen: Monitor, event: Zap, star: Star,
};

/** Name eines Symbols in der Sprache der Oberfläche (locales/<lang>/common.json → kindIcon.*). */
export const kindIconLabel = (name: KindIconName) => i18n.t(`common:kindIcon.${name}`);

/** KIND_ICON_LABEL[name] übersetzt bei jedem Zugriff neu (Getter) – neuer Code nimmt besser kindIconLabel(). */
export const KIND_ICON_LABEL: Readonly<Record<KindIconName, string>> = (() => {
  const out = {} as Record<KindIconName, string>;
  for (const name of Object.keys(KIND_ICON) as KindIconName[]) Object.defineProperty(out, name, { get: () => kindIconLabel(name), enumerable: true });
  return out;
})();

export function KindIcon({ name, size = 14 }: { name: string; size?: number }) {
  const Icon = KIND_ICON[name as KindIconName] ?? Star;
  return <Icon size={size} />;
}
