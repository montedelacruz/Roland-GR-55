import { GR55_SYSEX_CONFIG } from "./deviceConfig";
import {
  BROADCAST_IDENTITY_REQUEST_MESSAGE,
  parseIdentityReplyMessage,
} from "./lib/RolandSysExProtocol";

export type MIDIPortPair = {
  input: MIDIInput;
  output: MIDIOutput;
  /**
   * The GR-55's own configured Device ID (learned from its Identity Reply).
   * Manufacturer-specific DT1/RQ1 messages must target this exact ID — unlike
   * the Universal Identity Request, the unit does not respond to them when
   * addressed to ALL_DEVICES (0x7F).
   */
  deviceId: number;
};

const STORAGE_KEY = "gr55.midiPortIds";

export function isWebMidiSupported(): boolean {
  return typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;
}

export async function requestMIDIAccess(): Promise<MIDIAccess> {
  if (!isWebMidiSupported()) {
    throw new Error(
      "Web MIDI is not available in this browser. Use a Chromium-based browser (Chrome or Edge) over https or localhost."
    );
  }
  return navigator.requestMIDIAccess({ sysex: true });
}

export function listPorts(access: MIDIAccess): {
  inputs: MIDIInput[];
  outputs: MIDIOutput[];
} {
  return {
    inputs: Array.from(access.inputs.values()),
    outputs: Array.from(access.outputs.values()),
  };
}

/**
 * Sends a Universal Identity Request to each output in turn and listens across
 * all inputs for a matching GR-55 Identity Reply, to disambiguate the real
 * synth-engine port pair from any other port pairs the unit exposes over USB.
 */
export async function detectGR55(
  access: MIDIAccess,
  options?: { timeoutPerOutputMs?: number }
): Promise<MIDIPortPair | undefined> {
  const { inputs, outputs } = listPorts(access);
  const timeoutPerOutputMs = options?.timeoutPerOutputMs ?? 300;
  for (const output of outputs) {
    const found = await identifyViaOutput(output, inputs, timeoutPerOutputMs);
    if (found) {
      return { input: found.input, output, deviceId: found.deviceId };
    }
  }
  return undefined;
}

/**
 * Sends a Universal Identity Request on `output` and waits across `inputs`
 * for a matching GR-55 Identity Reply, resolving with the responding input
 * and the unit's own configured Device ID (needed for later DT1/RQ1 traffic).
 */
export async function identifyDeviceId(
  output: MIDIOutput,
  inputs: readonly MIDIInput[],
  timeoutMs = 300
): Promise<{ input: MIDIInput; deviceId: number } | undefined> {
  return identifyViaOutput(output, inputs, timeoutMs);
}

async function identifyViaOutput(
  output: MIDIOutput,
  inputs: readonly MIDIInput[],
  timeoutMs: number
): Promise<{ input: MIDIInput; deviceId: number } | undefined> {
  await output.open();
  await Promise.all(inputs.map((input) => input.open()));

  return new Promise((resolve) => {
    let settled = false;
    const handlers = new Map<MIDIInput, (event: Event) => void>();

    const finish = (result: { input: MIDIInput; deviceId: number } | undefined) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      for (const [input, handler] of handlers) {
        input.removeEventListener("midimessage", handler);
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish(undefined), timeoutMs);

    for (const input of inputs) {
      const handler = (event: Event) => {
        const data = (event as MIDIMessageEvent).data;
        if (!data) {
          return;
        }
        console.log(
          "[gr55-debug] midimessage on",
          input.name,
          Array.from(data)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join(" ")
        );
        const identity = parseIdentityReplyMessage(data);
        if (identity) {
          console.log("[gr55-debug] parsed identity reply:", identity);
        }
        if (
          identity &&
          identity.manufacturerId === GR55_SYSEX_CONFIG.manufacturerId &&
          identity.deviceFamily === GR55_SYSEX_CONFIG.familyCode &&
          identity.deviceModel === GR55_SYSEX_CONFIG.modelNumber
        ) {
          finish({ input, deviceId: identity.deviceId });
        }
      };
      handlers.set(input, handler);
      input.addEventListener("midimessage", handler);
    }

    console.log(
      "[gr55-debug] sending identity request on",
      output.name,
      BROADCAST_IDENTITY_REQUEST_MESSAGE.map((b) =>
        b.toString(16).padStart(2, "0")
      ).join(" ")
    );
    try {
      output.send(BROADCAST_IDENTITY_REQUEST_MESSAGE);
    } catch (e) {
      finish(undefined);
      throw e;
    }
  });
}

export function getStoredPortIds():
  | { inputId: string; outputId: string; deviceId: number }
  | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

export function storePortIds(
  inputId: string,
  outputId: string,
  deviceId: number
): void {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ inputId, outputId, deviceId })
  );
}

export function clearStoredPortIds(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function resolveStoredPorts(
  access: MIDIAccess
): MIDIPortPair | undefined {
  const stored = getStoredPortIds();
  if (!stored || typeof stored.deviceId !== "number") {
    return undefined;
  }
  const input = access.inputs.get(stored.inputId);
  const output = access.outputs.get(stored.outputId);
  return input && output
    ? { input, output, deviceId: stored.deviceId }
    : undefined;
}

export function onPortsChanged(
  access: MIDIAccess,
  callback: (event: MIDIConnectionEvent) => void
): () => void {
  const handler = (event: Event) => callback(event as MIDIConnectionEvent);
  access.addEventListener("statechange", handler);
  return () => access.removeEventListener("statechange", handler);
}
