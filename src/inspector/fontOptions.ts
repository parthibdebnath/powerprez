import { FONTS, FONT_GROUPS } from '../model/fonts';
import type { PopUpOption } from '../ui/controls';

/** Font picker entries: one submenu per group, each font previewed in itself.
 *  Fonts load only when their submenu opens (unicode-range subsets, ~20 KB each). */
export function fontMenuOptions(): PopUpOption<string>[] {
  return FONT_GROUPS.map((g) => ({
    label: g.label,
    submenu: FONTS.filter((f) => f.group === g.id).map((f) => ({
      value: f.name,
      label: f.label,
      hint: f.standIn ? `as ${f.standIn}` : undefined,
      style: { fontFamily: `"${f.name}"`, fontSize: 14 },
    })),
  }));
}
