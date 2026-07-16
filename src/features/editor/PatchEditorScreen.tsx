import { useEffect, useMemo, useState } from "react";
import { useLibrary } from "../library/libraryStore";
import { decodePatchName, patchAddressesAt, slotByIndex } from "../../gr55";
import { FieldList, StructGroup, type FieldChangeHandler } from "./PatchFields";
import { ModelingToneView } from "./ModelingToneView";
import { PcmToneView } from "./PcmToneView";
import { visibleEffectKeys } from "./effectTypeGrouping";
import "./PatchEditorScreen.css";

const TONE_TABS = ["PCM1", "PCM2", "Modeling", "Normal PU"] as const;
const EFFECT_TABS = [
  "Structure",
  "Amp",
  "Mod",
  "MFX",
  "Delay",
  "Reverb",
  "Chorus",
  "EQ",
] as const;
type ToneTab = (typeof TONE_TABS)[number];
type EffectTab = (typeof EFFECT_TABS)[number];

export function PatchEditorScreen({ slotIndex }: { slotIndex: number }) {
  const { state, closeEditor, setField, ensureLoaded } = useLibrary();
  const bytes = state.patches[slotIndex];
  const slot = slotByIndex(slotIndex);
  const addresses = useMemo(() => patchAddressesAt(0), []);
  const [section, setSection] = useState<"tone" | "effect">("tone");
  const [toneTab, setToneTab] = useState<ToneTab>("PCM1");
  const [effectTab, setEffectTab] = useState<EffectTab>("Structure");

  useEffect(() => {
    ensureLoaded(slotIndex).catch(() => {});
  }, [slotIndex, ensureLoaded]);

  const onChange: FieldChangeHandler = (address, fieldType, value) => {
    setField(slotIndex, address, fieldType, value);
  };

  if (!bytes) {
    const loading = state.loading.has(slotIndex);
    return (
      <div className="gr55-panel">
        <button className="gr55-button" onClick={closeEditor}>
          &larr; Back to Library
        </button>
        {loading && <p>Loading patch&hellip;</p>}
        {!loading && state.error && (
          <>
            <p className="gr55-error">{state.error}</p>
            <button
              className="gr55-button"
              onClick={() => ensureLoaded(slotIndex).catch(() => {})}
            >
              Retry
            </button>
          </>
        )}
        {!loading && !state.error && <p>No patch data loaded for this slot.</p>}
      </div>
    );
  }

  const mfxTypeLabel = addresses.mfx.mfxType.definition.type.decode(
    bytes,
    addresses.mfx.mfxType.address,
    addresses.mfx.mfxType.definition.type.size
  ) as string;
  const mfxOnlyKeys = visibleEffectKeys(
    Object.keys(addresses.mfx.definition.$),
    "mfx",
    mfxTypeLabel
  );

  const modTypeLabel = addresses.ampModNs.modType.definition.type.decode(
    bytes,
    addresses.ampModNs.modType.address,
    addresses.ampModNs.modType.definition.type.size
  ) as string;
  const modOnlyKeys = visibleEffectKeys(
    Object.keys(addresses.ampModNs.definition.$),
    "mod",
    modTypeLabel
  );

  const ampModNsKeys = Object.keys(addresses.ampModNs.definition.$);
  const ampOnlyKeys = new Set(
    ampModNsKeys.filter((key) => key.startsWith("amp"))
  );
  const nsOnlyKeys = new Set(ampModNsKeys.filter((key) => key.startsWith("ns")));

  const sendsAndEqKeys = Object.keys(addresses.sendsAndEq.definition.$);
  const delayOnlyKeys = new Set(
    sendsAndEqKeys.filter((key) => key.startsWith("delay"))
  );
  const reverbOnlyKeys = new Set(
    sendsAndEqKeys.filter((key) => key.startsWith("reverb"))
  );
  const chorusOnlyKeys = new Set(
    sendsAndEqKeys.filter((key) => key.startsWith("chorus"))
  );
  const eqOnlyKeys = new Set(
    sendsAndEqKeys.filter((key) => key.startsWith("eq") || key === "ezCharacter")
  );

  return (
    <div className="gr55-editor">
      <header className="gr55-editor__header">
        <button className="gr55-button" onClick={closeEditor}>
          &larr; Back to Library
        </button>
        <h1>
          {slot.label} &ldquo;{decodePatchName(bytes)}&rdquo;
        </h1>
      </header>

      <div className="gr55-editor__section-tabs">
        <button
          className={section === "tone" ? "gr55-tab gr55-tab--active" : "gr55-tab"}
          onClick={() => setSection("tone")}
        >
          Tone
        </button>
        <button
          className={section === "effect" ? "gr55-tab gr55-tab--active" : "gr55-tab"}
          onClick={() => setSection("effect")}
        >
          Effect
        </button>
      </div>

      {section === "tone" && (
        <>
          <div className="gr55-editor__sub-tabs">
            {TONE_TABS.map((tab) => (
              <button
                key={tab}
                className={
                  toneTab === tab ? "gr55-tab gr55-tab--active" : "gr55-tab"
                }
                onClick={() => setToneTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>

          {toneTab === "PCM1" && (
            <PcmToneView
              tone={addresses.patchPCMTone1}
              offset={addresses.patchPCMTone1Offset}
              bytes={bytes}
              onChange={onChange}
            />
          )}
          {toneTab === "PCM2" && (
            <PcmToneView
              tone={addresses.patchPCMTone2}
              offset={addresses.patchPCMTone2Offset}
              bytes={bytes}
              onChange={onChange}
            />
          )}
          {toneTab === "Modeling" && (
            <ModelingToneView
              modeling={addresses.modelingTone}
              bytes={bytes}
              onChange={onChange}
            />
          )}
          {toneTab === "Normal PU" && (
            <FieldList
              nodes={[addresses.common.normalPuMute, addresses.common.normalPuLevel]}
              bytes={bytes}
              onChange={onChange}
            />
          )}
        </>
      )}

      {section === "effect" && (
        <>
          <div className="gr55-editor__sub-tabs">
            {EFFECT_TABS.map((tab) => (
              <button
                key={tab}
                className={
                  effectTab === tab ? "gr55-tab gr55-tab--active" : "gr55-tab"
                }
                onClick={() => setEffectTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>

          {effectTab === "Structure" && (
            <FieldList
              nodes={[
                addresses.common.effectStructure,
                addresses.common.lineSelectModel,
                addresses.common.lineSelectNormalPU,
                addresses.patchPCMTone1.partOutputMFXSelect,
                addresses.patchPCMTone2.partOutputMFXSelect,
              ]}
              bytes={bytes}
              onChange={onChange}
            />
          )}
          {effectTab === "Amp" && (
            <>
              <StructGroup
                node={addresses.ampModNs}
                bytes={bytes}
                onChange={onChange}
                onlyKeys={ampOnlyKeys}
                title="Amp"
              />
              <StructGroup
                node={addresses.ampModNs}
                bytes={bytes}
                onChange={onChange}
                onlyKeys={nsOnlyKeys}
                title="Noise Suppressor"
              />
            </>
          )}
          {effectTab === "Mod" && (
            <StructGroup
              node={addresses.ampModNs}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={modOnlyKeys}
              title={`Mod (${modTypeLabel})`}
            />
          )}
          {effectTab === "MFX" && (
            <StructGroup
              node={addresses.mfx}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={mfxOnlyKeys}
              title={`MFX (${mfxTypeLabel})`}
            />
          )}
          {effectTab === "Delay" && (
            <StructGroup
              node={addresses.sendsAndEq}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={delayOnlyKeys}
              title="Delay"
            />
          )}
          {effectTab === "Reverb" && (
            <StructGroup
              node={addresses.sendsAndEq}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={reverbOnlyKeys}
              title="Reverb"
            />
          )}
          {effectTab === "Chorus" && (
            <StructGroup
              node={addresses.sendsAndEq}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={chorusOnlyKeys}
              title="Chorus"
            />
          )}
          {effectTab === "EQ" && (
            <StructGroup
              node={addresses.sendsAndEq}
              bytes={bytes}
              onChange={onChange}
              onlyKeys={eqOnlyKeys}
              title="EQ"
            />
          )}
        </>
      )}
    </div>
  );
}
