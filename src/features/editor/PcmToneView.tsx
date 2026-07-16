import type { AtomReference, StructDefinition } from "../../gr55/lib/RolandAddressMap";
import type { FieldChangeHandler } from "./PatchFields";
import { FieldList } from "./PatchFields";
import {
  CollapsibleTier,
  StringLevelRow,
  TierSection,
  type AccordionSectionSpec,
  type LeafNode,
} from "./ToneSections";

const SOUND_DESIGN_SECTIONS: readonly { key: string; title: string; fieldKeys: readonly string[] }[] = [
  {
    key: "filter",
    title: "Filter (TVF)",
    fieldKeys: [
      "tvfFilterType",
      "tvfCutoffFrequencyOffset",
      "tvfResonanceOffset",
      "tvfCutoffVelocitySens",
      "tvfCutoffVelocityCurve",
      "tvfCutoffKeyfollowOffset",
      "nuanceCutoffSens",
      "tvfEnvDepthOffset",
      "tvfEnvTime1Offset",
      "tvfEnvTime2Offset",
      "tvfEnvLevel3Offset",
      "tvfEnvTime4Offset",
      "tvfEnvTime1VelocitySensOffset",
      "tvfEnvTime1NuanceSensOffset",
    ],
  },
  {
    key: "amp",
    title: "Amp (TVA)",
    fieldKeys: [
      "tvaLevelVelocitySensOffset",
      "tvaLevelVelocityCurve",
      "tvaEnvTime1Offset",
      "tvaEnvTime2Offset",
      "tvaEnvLevel3Offset",
      "tvaEnvTime4Offset",
      "tvaEnvTime1VelocitySensOffset",
      "tvaEnvTime1NuanceSensOffset",
      "nuanceLevelSens",
    ],
  },
  {
    key: "pitchEnv",
    title: "Pitch Env",
    fieldKeys: [
      "pitchEnvVelocitySensOffset",
      "pitchEnvOffset",
      "pitchEnvTime1Offset",
      "pitchEnvTime2Offset",
    ],
  },
  {
    key: "lfo",
    title: "LFO",
    fieldKeys: [
      "lfo1Rate",
      "lfo1PitchDepthOffset",
      "lfo1TVFDepthOffset",
      "lfo1TVADepthOffset",
      "lfo1PanDepthOffset",
      "lfo2Rate",
      "lfo2PitchDepthOffset",
      "lfo2TVFDepthOffset",
      "lfo2TVADepthOffset",
      "lfo2PanDepthOffset",
    ],
  },
];

const SOUND_DESIGN_PARAM_COUNT = SOUND_DESIGN_SECTIONS.reduce(
  (sum, section) => sum + section.fieldKeys.length,
  0
);

/**
 * Tiered PCM Tone view (Tier 1 Overview / Tier 2 Tuning & Play Response /
 * Tier 3 String Balance / Tier 4 Sound Design) per
 * gr55-tone-ui-restructure-instructions.md. Same structure for PCM1 and
 * PCM2 — only the address nodes passed in differ.
 */
export function PcmToneView({
  tone,
  offset,
  bytes,
  onChange,
}: {
  tone: AtomReference<StructDefinition<any>>;
  offset: AtomReference<StructDefinition<any>>;
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  const t = tone as unknown as Record<string, LeafNode>;
  const o = offset as unknown as Record<string, LeafNode>;

  const soundDesignSections: AccordionSectionSpec[] = SOUND_DESIGN_SECTIONS.map(
    (section) => ({
      key: section.key,
      title: section.title,
      nodes: section.fieldKeys.map((key) => o[key]),
    })
  );

  return (
    <div className="gr55-tone-tiers">
      <TierSection prominence="primary">
        <FieldList
          nodes={[
            t.toneSelect,
            t.muteSwitch,
            t.partLevel,
            t.partPan,
            t.partOctaveShift,
            t.chromatic,
            t.legatoSwitch,
            t.nuanceSwitch,
          ]}
          bytes={bytes}
          onChange={onChange}
        />
      </TierSection>

      <TierSection prominence="secondary" title="Tuning & Play Response">
        <FieldList
          nodes={[
            t.partCoarseTune,
            t.partFineTune,
            t.partPortamentoSwitch,
            t.portamentoTime,
            o.partPortamentoType,
            t.releaseMode,
            t.partOutputMFXSelect,
          ]}
          bytes={bytes}
          onChange={onChange}
        />
      </TierSection>

      <StringLevelRow
        nodes={[
          t.string1Level,
          t.string2Level,
          t.string3Level,
          t.string4Level,
          t.string5Level,
          t.string6Level,
        ]}
        bytes={bytes}
        onChange={onChange}
      />

      <CollapsibleTier
        toggleLabel={`Sound Design (${SOUND_DESIGN_PARAM_COUNT} params)`}
        sections={soundDesignSections}
        bytes={bytes}
        onChange={onChange}
      />
    </div>
  );
}
