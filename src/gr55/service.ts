import { saveAndSelectUserPatch } from "./commands";
import {
  clearDefaultTemplate as clearStoredDefaultTemplate,
  hasStoredDefaultTemplate,
  loadDefaultTemplate,
  storeDefaultTemplate,
} from "./defaultTemplate";
import type { AtomReference, FieldDefinition } from "./lib/RolandAddressMap";
import {
  detectGR55,
  identifyDeviceId,
  isWebMidiSupported,
  listPorts,
  onPortsChanged,
  requestMIDIAccess,
  resolveStoredPorts,
  storePortIds,
  type MIDIPortPair,
} from "./midiPort";
import { GR55TransferQueue } from "./transferQueue";
import {
  decodePatchNameBytes,
  NAME_LENGTH,
  NAME_OFFSET,
  PATCH_REGIONS,
  PATCH_SIZE,
  slotByIndex,
  TEMPORARY_PATCH_BASE_ADDRESS,
  USER_PATCH_SLOTS,
} from "./userPatches";

export type GR55ConnectionListener = (connected: boolean) => void;

/**
 * Reads one full patch as PATCH_REGIONS' separate struct regions rather than
 * one contiguous PATCH_SIZE-byte span — the GR-55 never replies to a read
 * that lands in the reserved gaps between top-level struct blocks.
 */
async function readPatchAt(
  queue: GR55TransferQueue,
  baseAddress: number
): Promise<Uint8Array> {
  const result = new Uint8Array(PATCH_SIZE);
  for (const region of PATCH_REGIONS) {
    const bytes = await queue.requestRaw(baseAddress + region.offset, region.size);
    result.set(bytes, region.offset);
  }
  return result;
}

/** Writes one full patch region-by-region, matching readPatchAt's layout. */
async function writePatchAt(
  queue: GR55TransferQueue,
  baseAddress: number,
  valueBytes: Uint8Array
): Promise<void> {
  for (const region of PATCH_REGIONS) {
    await queue.writeRaw(
      baseAddress + region.offset,
      valueBytes.subarray(region.offset, region.offset + region.size)
    );
  }
}

/**
 * The one MIDI seam for the whole app (per the project brief's suggested
 * stack). Everything else works against local state and calls into this.
 */
class GR55Service {
  private access: MIDIAccess | undefined;
  private ports: MIDIPortPair | undefined;
  private queue: GR55TransferQueue | undefined;
  private detachStateListener: (() => void) | undefined;
  private readonly listeners = new Set<GR55ConnectionListener>();

  isSupported(): boolean {
    return isWebMidiSupported();
  }

  isConnected(): boolean {
    return this.queue != null;
  }

  onConnectionChange(listener: GR55ConnectionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const connected = this.isConnected();
    for (const listener of this.listeners) {
      listener(connected);
    }
  }

  async requestAccess(): Promise<MIDIAccess> {
    this.access = await requestMIDIAccess();
    this.watchForDisconnect();
    return this.access;
  }

  /** Enumerates the currently available MIDI ports. Call requestAccess() first. */
  listAvailablePorts(): { inputs: MIDIInput[]; outputs: MIDIOutput[] } {
    if (!this.access) {
      throw new Error("Call requestAccess() before listing ports");
    }
    return listPorts(this.access);
  }

  /**
   * Requests MIDI access, then tries the previously-persisted port pair
   * before falling back to auto-detect via a Universal Identity Request.
   */
  async autoConnect(): Promise<MIDIPortPair | undefined> {
    const access = await this.requestAccess();
    const stored = resolveStoredPorts(access);
    const pair = stored ?? (await detectGR55(access));
    console.log(
      "[gr55-debug] autoConnect resolved via",
      stored ? "stored ports" : "detectGR55",
      "pair:",
      pair && { inputName: pair.input.name, outputName: pair.output.name, deviceId: pair.deviceId }
    );
    if (pair) {
      await this.usePorts(pair);
    }
    return pair;
  }

  /** Manual override — connect to a specific input/output pair chosen by the user. */
  async connectTo(inputId: string, outputId: string): Promise<void> {
    if (!this.access) {
      await this.requestAccess();
    }
    const input = this.access!.inputs.get(inputId);
    const output = this.access!.outputs.get(outputId);
    if (!input || !output) {
      throw new Error("Selected MIDI port is no longer available");
    }
    // Manual selection skips the auto-detect handshake, so identify the
    // unit's Device ID directly on the chosen pair — DT1/RQ1 traffic is
    // ignored unless addressed to that exact ID (see MIDIPortPair.deviceId).
    const identified = await identifyDeviceId(output, [input]);
    if (!identified) {
      throw new Error(
        "Selected port didn't respond to an Identity Request — is this the GR-55's port?"
      );
    }
    await this.usePorts({ input, output, deviceId: identified.deviceId });
  }

  private async usePorts(pair: MIDIPortPair): Promise<void> {
    await Promise.all([pair.input.open(), pair.output.open()]);
    this.queue?.dispose();
    this.ports = pair;
    this.queue = new GR55TransferQueue(pair);
    storePortIds(pair.input.id, pair.output.id, pair.deviceId);
    this.notify();
  }

  private watchForDisconnect(): void {
    if (!this.access || this.detachStateListener) {
      return;
    }
    this.detachStateListener = onPortsChanged(this.access, (event) => {
      const port = event.port;
      if (!port || !this.ports) {
        return;
      }
      if (
        (port.id === this.ports.input.id || port.id === this.ports.output.id) &&
        port.state === "disconnected"
      ) {
        this.disconnect();
      }
    });
  }

  disconnect(): void {
    this.queue?.dispose();
    this.queue = undefined;
    this.ports = undefined;
    this.notify();
  }

  private requireQueue(): GR55TransferQueue {
    if (!this.queue) {
      throw new Error("Not connected to a GR-55");
    }
    return this.queue;
  }

  /** Reads a full user patch as a raw byte buffer — the local working copy for slot `slotIndex`. */
  async readPatch(slotIndex: number): Promise<Uint8Array> {
    const slot = slotByIndex(slotIndex);
    return readPatchAt(this.requireQueue(), slot.baseAddress);
  }

  /** Reads just the patch name for `slotIndex` — cheap, single-chunk read used for the eager library sync. */
  async readPatchName(slotIndex: number): Promise<string> {
    const slot = slotByIndex(slotIndex);
    const nameBytes = await this.requireQueue().requestRaw(
      slot.baseAddress + NAME_OFFSET,
      NAME_LENGTH
    );
    return decodePatchNameBytes(nameBytes);
  }

  /**
   * Reads just the patch names for all 297 user slots — the fast "read the
   * unit into local state" sync run at connect time. Full patch bodies are
   * fetched lazily on demand (see LibraryProvider.ensureLoaded) once an
   * action actually needs them.
   */
  async readAllPatchNames(
    onProgress?: (done: number, total: number) => void
  ): Promise<Map<number, string>> {
    const total = USER_PATCH_SLOTS.length;
    const results = new Map<number, string>();
    let done = 0;
    for (const slot of USER_PATCH_SLOTS) {
      results.set(slot.slotIndex, await this.readPatchName(slot.slotIndex));
      onProgress?.(++done, total);
    }
    return results;
  }

  /** Reads the Temporary Patch (edit buffer) as a raw byte buffer. */
  async readTemporaryPatch(): Promise<Uint8Array> {
    return readPatchAt(this.requireQueue(), TEMPORARY_PATCH_BASE_ADDRESS);
  }

  /** Writes a single field immediately — for real-time edits to the Temporary Patch (edit buffer). */
  async writeParam<T extends FieldDefinition<any>>(
    field: AtomReference<T>,
    value: ReturnType<T["type"]["decode"]>
  ): Promise<void> {
    const bytes = new Uint8Array(field.definition.size);
    field.definition.type.encode(value, bytes, 0, field.definition.size);
    await this.requireQueue().writeRaw(field.address, bytes);
  }

  /**
   * Pushes the full byte buffer for each dirty slot directly to its User-area
   * address (0x20...) — the efficient batch path for reorg/duplicate/overwrite,
   * bypassing the temp-patch save dance.
   */
  async writeChangedSlots(
    dirty: Iterable<number>,
    slots: ReadonlyMap<number, Uint8Array>
  ): Promise<void> {
    const queue = this.requireQueue();
    await Promise.all(
      Array.from(dirty, (slotIndex) => {
        const slot = slotByIndex(slotIndex);
        const bytes = slots.get(slotIndex);
        if (!bytes) {
          throw new Error(`Missing local data for dirty slot ${slotIndex}`);
        }
        return writePatchAt(queue, slot.baseAddress, bytes);
      })
    );
  }

  /** The hardware-WRITE equivalent: saves the current Temporary Patch into a user slot. */
  async saveToSlot(userPatchNumber: number): Promise<void> {
    await saveAndSelectUserPatch(this.requireQueue(), userPatchNumber);
  }

  /**
   * Reads `slotIndex` from the unit and stores it as the built-in template
   * used by "New (default)". Intended to be run once, pointed at a
   * factory-fresh USER slot on an unmodified unit.
   */
  async captureDefaultTemplate(slotIndex: number): Promise<void> {
    const bytes = await this.readPatch(slotIndex);
    storeDefaultTemplate(bytes);
  }

  hasDefaultTemplate(): boolean {
    return hasStoredDefaultTemplate();
  }

  /** Raw bytes for "New (default)", or undefined if none has been captured yet. */
  getDefaultTemplate(): Uint8Array | undefined {
    return loadDefaultTemplate();
  }

  clearDefaultTemplate(): void {
    clearStoredDefaultTemplate();
  }
}

export const gr55 = new GR55Service();
