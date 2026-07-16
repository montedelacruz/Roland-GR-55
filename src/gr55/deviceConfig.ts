import type { RolandSysExConfig } from "./lib/RolandSysExProtocol";

// Sourced from gr55-remote's RolandDevices.ts (MIT-licensed) — trimmed to just
// the fields our RolandSysExConfig still declares.
export const GR55_SYSEX_CONFIG: RolandSysExConfig = {
  description: "Roland GR-55",
  manufacturerId: 0x41,
  addressBytes: 4,
  modelId: [0x00, 0x00, 0x53],
  familyCode: 0x5302,
  modelNumber: 0x0000,
};
