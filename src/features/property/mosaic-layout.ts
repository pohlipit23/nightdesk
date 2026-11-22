// The image mosaic's slot assignment (amended 2026-11-22, image mosaic): which photographs the mosaic shows and
// in which grid area each one sits. Pure. The grid itself (the template for each count, the phone's
// collapse) is photos.css; the area names here are the names its templates use, so the two stay in step.

/** The most photographs the mosaic shows: one large and six small. The rest are one press away (the viewer). */
export const MOSAIC_MAX = 7;

/** Grid area names, in the order the photographs fill them. `a` is the large photograph. */
export const MOSAIC_AREAS = ["a", "b", "c", "d", "e", "f", "g"] as const;
export type MosaicArea = (typeof MOSAIC_AREAS)[number];

export interface MosaicSlot {
  /** The photograph's place in the gallery, from 0. */
  index: number;
  area: MosaicArea;
  /** True for the large photograph. */
  hero: boolean;
}

export interface MosaicLayout {
  /** How many photographs the mosaic shows: `min(count, MOSAIC_MAX)`. Every one fills its own slot. */
  shown: number;
  /** How many loaded photographs it does not show. */
  hidden: number;
  slots: MosaicSlot[];
}

/**
 * The slots for `count` loaded photographs, in gallery order: the first is the large one, the next fill the
 * small ones. There is one slot per photograph shown and no slot without one, so a hotel with few photographs
 * gets a smaller mosaic and never an empty frame.
 */
export function mosaicLayout(count: number): MosaicLayout {
  const loaded = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const shown = Math.min(loaded, MOSAIC_MAX);
  const slots = MOSAIC_AREAS.slice(0, shown).map((area, index): MosaicSlot => ({ index, area, hero: index === 0 }));
  return { shown, hidden: loaded - shown, slots };
}
