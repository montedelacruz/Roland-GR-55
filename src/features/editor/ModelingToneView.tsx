import { useEffect, useState } from "react";
import type { AtomReference, StructDefinition } from "../../gr55/lib/RolandAddressMap";
import { FieldList, type FieldChangeHandler } from "./PatchFields";
import { AccordionItem, StringLevelRow, TierSection, type LeafNode } from "./ToneSections";
import "./ModelingToneView.css";

/**
 * Modeling category -> field group mapping, verified against
 * PatchModelingToneStruct in RolandGR55AddressMap.ts (not just field-name
 * prefixes). Two corrections vs. the initial instructions draft:
 * - "AC" is a single top-level category whose own Tone Number field further
 *   selects STEEL/NYLON/SITAR/BANJO/RESO (there's no separate top-level
 *   "Sitar/Banjo/Reso" category).
 * - "GR-300" is not a top-level category; it's the "ANALOG GR" Tone Number
 *   option under the SYNTH category (address-adjacent to the other SYNTH
 *   sub-types, gated by the same toneNumberSynth_* selector).
 */
type CategoryGroup =
  | { kind: "flat"; toneNumberKey: string; fieldKeys: readonly string[] }
  | { kind: "sub"; toneNumberKey: string; subGroups: Record<string, readonly string[]> };

type ModelingModeSpec = {
  categoryKey: string;
  categories: Record<string, CategoryGroup>;
};

const GR300_FIELD_SUFFIXES = [
  "gr300Mode",
  "gr300Comp",
  "gr300Cutoff",
  "gr300Resonance",
  "gr300EnvModSwitch",
  "gr300EnvModSens",
  "gr300EnvModAttack",
  "gr300PitchSwitch",
  "gr300PitchA",
  "gr300PitchAFine",
  "gr300PitchB",
  "gr300PitchBFine",
  "gr300PitchDuet",
  "gr300SweepSwitch",
  "gr300SweepRise",
  "gr300SweepFall",
  "gr300VibratoSwitch",
  "gr300VibratoRate",
  "gr300VibratoDepth",
] as const;

const FILTER_BASS_FIELD_SUFFIXES = [
  "filterBassCutoff",
  "filterBassResonance",
  "filterBassFilterDecay",
  "filterBassTouchSens",
  "filterBassColor",
] as const;

const CRYSTAL_FIELD_SUFFIXES = [
  "crystalAttackLength",
  "crystalModTune",
  "crystalModDepth",
  "crystalAttackLevel",
  "crystalBody",
  "crystalSustain",
] as const;

const ORGAN_FIELD_SUFFIXES = [
  "organFeet16",
  "organFeet8",
  "organFeet4",
  "organSustain",
] as const;

const BRASS_FIELD_SUFFIXES = [
  "brassCutoff",
  "brassResonance",
  "brassTouchSens",
  "brassSustain",
] as const;

function synthSubGroups(suffix: "_guitar" | "_bass"): Record<string, readonly string[]> {
  return {
    "ANALOG GR": GR300_FIELD_SUFFIXES.map((key) => key + suffix),
    "WAVE SYNTH": ["waveSynthType" + suffix, "waveSynthColor" + suffix],
    "FILTER BASS": FILTER_BASS_FIELD_SUFFIXES.map((key) => key + suffix),
    CRYSTAL: CRYSTAL_FIELD_SUFFIXES.map((key) => key + suffix),
    ORGAN: ORGAN_FIELD_SUFFIXES.map((key) => key + suffix),
    BRASS: BRASS_FIELD_SUFFIXES.map((key) => key + suffix),
  };
}

const GUITAR_MODE_SPEC: ModelingModeSpec = {
  categoryKey: "toneCategory_guitar",
  categories: {
    "E.GTR": {
      kind: "flat",
      toneNumberKey: "toneNumberEGtr_guitar",
      fieldKeys: [
        "eGuitarPickupSelect3_guitar",
        "eGuitarPickupSelect5_guitar",
        "eGuitarPickupSelectLips_guitar",
        "eGuitarVolume_guitar",
        "eGuitarTone_guitar",
      ],
    },
    AC: {
      kind: "sub",
      toneNumberKey: "toneNumberAc_guitar",
      subGroups: {
        STEEL: ["steelType_guitar", "steelBody_guitar", "steelTone_guitar"],
        NYLON: ["nylonBody_guitar", "nylonAttack_guitar", "nylonTone_guitar"],
        SITAR: [
          "sitarPickup_guitar",
          "sitarSens_guitar",
          "sitarBody_guitar",
          "sitarColor_guitar",
          "sitarDecay_guitar",
          "sitarBuzz_guitar",
          "sitarAttack_guitar",
          "sitarTone_guitar",
        ],
        BANJO: ["banjoAttack_guitar", "banjoReso_guitar", "banjoTone_guitar"],
        RESO: ["resoSustain_guitar", "resoResonance_guitar", "resoTone_guitar"],
      },
    },
    "E.BASS": {
      kind: "flat",
      toneNumberKey: "toneNumberEBass_guitar",
      fieldKeys: [
        "eBassRearVolume_guitar",
        "eBassFrontVolume_guitar",
        "eBassVolume_guitar",
        "eBassTone_guitar",
      ],
    },
    SYNTH: {
      kind: "sub",
      toneNumberKey: "toneNumberSynth_guitar",
      subGroups: synthSubGroups("_guitar"),
    },
  },
};

const BASS_MODE_SPEC: ModelingModeSpec = {
  categoryKey: "toneCategory_bass",
  categories: {
    "E.BASS": {
      kind: "flat",
      toneNumberKey: "toneNumberEBass_bass",
      fieldKeys: [
        "eBassRearVolume_bass",
        "eBassFrontVolume_bass",
        "eBassVolume_bass",
        "eBassTone_bass",
        "eBassTreble_bass",
        "eBassBass_bass",
        "eBassActiveTreble_bass",
        "eBassActiveBass_bass",
        "eBassRearTone_bass",
        "eBassFrontTone_bass",
        "eBassPickupSelect_bass",
        "eBassTrebleSwitch_bass",
        "eBassBassSwitch_bass",
        "eBassRhythmSoloSwitch_bass",
      ],
    },
    "E.GTR": {
      kind: "flat",
      toneNumberKey: "toneNumberEGtr_bass",
      fieldKeys: [
        "eGuitarPickupSelect3_bass",
        "eGuitarPickupSelect5_bass",
        "eGuitarVolume_bass",
        "eGuitarTone_bass",
      ],
    },
    SYNTH: {
      kind: "sub",
      toneNumberKey: "toneNumberSynth_bass",
      subGroups: synthSubGroups("_bass"),
    },
  },
};

function decodeValue(node: LeafNode, bytes: Uint8Array): unknown {
  const type = node.definition.type;
  return type.decode(bytes, node.address, type.size);
}

/** Renders only the category selector + matching Tone Number field + the field group for the currently selected category (and sub-type, if any) — re-evaluated on every render from the live byte values. */
function ModelingModeView({
  spec,
  modeling,
  bytes,
  onChange,
}: {
  spec: ModelingModeSpec;
  modeling: Record<string, LeafNode>;
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  const categoryNode = modeling[spec.categoryKey];
  const categoryValue = decodeValue(categoryNode, bytes) as string;
  const group = spec.categories[categoryValue];
  const toneNumberNode = group ? modeling[group.toneNumberKey] : undefined;

  let fieldKeys: readonly string[] = [];
  if (group) {
    if (group.kind === "flat") {
      fieldKeys = group.fieldKeys;
    } else if (toneNumberNode) {
      const toneNumberValue = decodeValue(toneNumberNode, bytes) as string;
      fieldKeys = group.subGroups[toneNumberValue] ?? [];
    }
  }

  return (
    <div className="gr55-modeling-mode">
      <FieldList
        nodes={toneNumberNode ? [categoryNode, toneNumberNode] : [categoryNode]}
        bytes={bytes}
        onChange={onChange}
      />
      {fieldKeys.length > 0 && (
        <FieldList
          nodes={fieldKeys.map((key) => modeling[key])}
          bytes={bytes}
          onChange={onChange}
        />
      )}
    </div>
  );
}

/**
 * Modeling tab: Common (always visible) + Guitar Mode / Bass Mode sub-tabs
 * with category-driven conditional field groups. Per
 * gr55-tone-ui-restructure-instructions.md section 2.
 */
export function ModelingToneView({
  modeling,
  bytes,
  onChange,
}: {
  modeling: AtomReference<StructDefinition<any>>;
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  const m = modeling as unknown as Record<string, LeafNode>;
  const [mode, setMode] = useState<"guitar" | "bass">("guitar");
  const [twelveStrOpen, setTwelveStrOpen] = useState(false);

  const twelveStrOn = decodeValue(m.twelveStrSwitch, bytes) as boolean;
  useEffect(() => {
    if (twelveStrOn) {
      setTwelveStrOpen(true);
    }
  }, [twelveStrOn]);

  return (
    <div className="gr55-modeling-tone">
      <TierSection prominence="primary" title="Common">
        <FieldList nodes={[m.level, m.muteSwitch]} bytes={bytes} onChange={onChange} />
        <StringLevelRow
          nodes={[
            m.string1Level,
            m.string2Level,
            m.string3Level,
            m.string4Level,
            m.string5Level,
            m.string6Level,
          ]}
          bytes={bytes}
          onChange={onChange}
        />
        <div className="gr55-pitch-shift-grid">
          <div className="gr55-pitch-shift-grid__row">
            <span className="gr55-pitch-shift-grid__row-label">Shift</span>
            <FieldList
              nodes={[
                m.pitchShiftString1,
                m.pitchShiftString2,
                m.pitchShiftString3,
                m.pitchShiftString4,
                m.pitchShiftString5,
                m.pitchShiftString6,
              ]}
              bytes={bytes}
              onChange={onChange}
            />
          </div>
          <div className="gr55-pitch-shift-grid__row">
            <span className="gr55-pitch-shift-grid__row-label">Fine</span>
            <FieldList
              nodes={[
                m.pitchShiftFineString1,
                m.pitchShiftFineString2,
                m.pitchShiftFineString3,
                m.pitchShiftFineString4,
                m.pitchShiftFineString5,
                m.pitchShiftFineString6,
              ]}
              bytes={bytes}
              onChange={onChange}
            />
          </div>
        </div>
        <FieldList nodes={[m.twelveStrSwitch]} bytes={bytes} onChange={onChange} />
        <AccordionItem
          title="12-String"
          open={twelveStrOpen}
          onToggle={() => setTwelveStrOpen((open) => !open)}
        >
          <FieldList
            nodes={[
              m.twelveStrDirectLevel,
              m.twelveStrShiftString1,
              m.twelveStrFineString1,
              m.twelveStrShiftString2,
              m.twelveStrFineString2,
              m.twelveStrShiftString3,
              m.twelveStrFineString3,
              m.twelveStrShiftString4,
              m.twelveStrFineString4,
              m.twelveStrShiftString5,
              m.twelveStrFineString5,
              m.twelveStrShiftString6,
              m.twelveStrFineString6,
            ]}
            bytes={bytes}
            onChange={onChange}
          />
        </AccordionItem>
        <FieldList
          nodes={[m.nsSwitch, m.nsThreshold, m.nsRelease]}
          bytes={bytes}
          onChange={onChange}
        />
      </TierSection>

      <div className="gr55-editor__sub-tabs">
        <button
          type="button"
          className={mode === "guitar" ? "gr55-tab gr55-tab--active" : "gr55-tab"}
          onClick={() => setMode("guitar")}
        >
          Guitar Mode
        </button>
        <button
          type="button"
          className={mode === "bass" ? "gr55-tab gr55-tab--active" : "gr55-tab"}
          onClick={() => setMode("bass")}
        >
          Bass Mode
        </button>
      </div>

      {mode === "guitar" ? (
        <ModelingModeView
          spec={GUITAR_MODE_SPEC}
          modeling={m}
          bytes={bytes}
          onChange={onChange}
        />
      ) : (
        <ModelingModeView
          spec={BASS_MODE_SPEC}
          modeling={m}
          bytes={bytes}
          onChange={onChange}
        />
      )}
    </div>
  );
}
