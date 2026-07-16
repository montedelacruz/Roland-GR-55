import {
  getAddresses,
  StructDefinition,
  type AbsoluteAddressMap,
} from "./lib/RolandAddressMap";
import { PatchStruct } from "./lib/RolandGR55AddressMap";
import { RolandGR55PatchMapGuitarMode } from "./lib/RolandGR55PatchMap";
import { pack7 } from "./lib/RolandSysExProtocol";

export type UserPatchSlot = {
  /** 0-based user patch number (0..296), as used by the save command and the 0x20... base address formula. */
  slotIndex: number;
  /** Bank-slot label as shown on the hardware, e.g. "01-1". */
  label: string;
  /** Packed base address of this slot's patch data in the User area (0x20000000 + slotIndex * 0x10000). */
  baseAddress: number;
};

/** The 297 user slots (99 banks x 3), in hardware order. Excludes LEAD/RHYTHM/OTHER (ROM) patches. */
export const USER_PATCH_SLOTS: readonly UserPatchSlot[] =
  RolandGR55PatchMapGuitarMode.patchList
    .filter((patch) => patch.userPatch != null)
    .map((patch) => ({
      slotIndex: patch.userPatch!.patchNumber,
      label: patch.patchNumberLabel,
      baseAddress: patch.userPatch!.baseAddress,
    }));

export const USER_PATCH_COUNT = USER_PATCH_SLOTS.length;

const SLOT_BY_INDEX = new Map(
  USER_PATCH_SLOTS.map((slot) => [slot.slotIndex, slot])
);

/** Looks up a user slot's fixed metadata (label/address) by its 0-based slot index. */
export function slotByIndex(slotIndex: number): UserPatchSlot {
  const slot = SLOT_BY_INDEX.get(slotIndex);
  if (!slot) {
    throw new Error(`Invalid user patch slot index: ${slotIndex}`);
  }
  return slot;
}

export type PatchAddressMap = AbsoluteAddressMap<StructDefinition<typeof PatchStruct>>;

/** Absolute field addresses for the Patch struct rooted at `baseAddress` — works for the temp patch or any user slot. */
export function patchAddressesAt(baseAddress: number): PatchAddressMap {
  return getAddresses(
    new StructDefinition(0, "Patch", PatchStruct),
    baseAddress
  );
}

export const TEMPORARY_PATCH_BASE_ADDRESS = pack7(0x18000000);
export const TEMPORARY_PATCH_ADDRESSES = patchAddressesAt(
  TEMPORARY_PATCH_BASE_ADDRESS
);

/** Packed byte length of one full patch (Common + MFX + sends/EQ + amp/mod/NS + tones). */
export const PATCH_SIZE = new StructDefinition(0, "Patch", PatchStruct).size;

export type PatchRegion = { readonly offset: number; readonly size: number };

/**
 * The top-level struct regions within a patch (Common, MFX, sends/EQ,
 * Amp/Mod/NS, tones). There are large reserved gaps between some of them
 * (e.g. ~1000 bytes between Amp/Mod/NS and the Modeling Tone block) that the
 * GR-55 won't serve a read into — it simply never replies. Bulk reads/writes
 * must therefore be split at these boundaries rather than treated as one
 * contiguous PATCH_SIZE-byte transfer.
 */
export const PATCH_REGIONS: readonly PatchRegion[] = Object.values(PatchStruct)
  .map((def) => ({ offset: def.offset, size: def.size }))
  .sort((a, b) => a.offset - b.offset);

const NAME_FIELD = PatchStruct.common.$.patchName;
export const NAME_OFFSET = PatchStruct.common.offset + NAME_FIELD.offset;
export const NAME_LENGTH = NAME_FIELD.type.size;

/** Reads the patch name out of a full raw patch byte buffer (as returned by GR55Service.readPatch). */
export function decodePatchName(patchBytes: Uint8Array): string {
  return NAME_FIELD.type.decode(patchBytes, NAME_OFFSET, NAME_LENGTH).trim();
}

/** Reads the patch name out of a standalone name-field buffer (as returned by GR55Service.readPatchName). */
export function decodePatchNameBytes(nameBytes: Uint8Array): string {
  return NAME_FIELD.type.decode(nameBytes, 0, NAME_LENGTH).trim();
}

/** Mutates `patchBytes` in place, writing `name` into its Patch Name field. */
export function encodePatchName(patchBytes: Uint8Array, name: string): void {
  NAME_FIELD.type.encode(name, patchBytes, NAME_OFFSET, NAME_LENGTH);
}
