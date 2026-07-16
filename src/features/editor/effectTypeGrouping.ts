const PREFIX_OVERRIDES: Record<string, string> = {
  "GUITAR AMP SIM": "gtrAmpSim",
  "3TAP PAN DELAY": "threeTapDelay",
};

/**
 * Derives a struct field-name prefix from an effect-type enum label, e.g.
 * "SUPER FILTER" -> "superFilter". Matches the naming convention used
 * throughout PatchStruct's mfx/mod parameter blocks, with a couple of
 * one-off exceptions the address map's author chose (see PREFIX_OVERRIDES).
 */
export function prefixForTypeLabel(label: string): string {
  if (label in PREFIX_OVERRIDES) {
    return PREFIX_OVERRIDES[label];
  }
  return label
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((word, i) =>
      i === 0
        ? word.toLowerCase()
        : word[0].toUpperCase() + word.slice(1).toLowerCase()
    )
    .join("");
}

/**
 * A struct like `mfx` or the MOD half of `ampModNs` packs the parameter
 * blocks for every selectable effect type back-to-back, plus a handful of
 * always-relevant controls (switch/type/pan/send levels) that all share
 * `ownPrefix`. Only one type's block is meaningful at a time, matching the
 * hardware's own single-page-per-type UI, so this returns the set of field
 * keys that should actually be shown for the struct's current type value.
 */
export function visibleEffectKeys(
  allKeys: string[],
  ownPrefix: string,
  currentTypeLabel: string
): Set<string> {
  const typePrefix = prefixForTypeLabel(currentTypeLabel);
  return new Set(
    allKeys.filter(
      (key) => key.startsWith(ownPrefix) || key.startsWith(typePrefix)
    )
  );
}
