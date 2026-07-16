import { pack7 } from "./lib/RolandSysExProtocol";
import type { GR55TransferQueue } from "./transferQueue";

/**
 * Writes the current Temporary Patch (edit buffer) to a User slot — the
 * SysEx equivalent of pressing WRITE on the hardware.
 *
 * Ported from gr55-remote's RolandGR55Commands.tsx (MIT-licensed), adapted to
 * our own GR55TransferQueue instead of RolandDataTransferContext.
 */
export async function saveAndSelectUserPatch(
  queue: GR55TransferQueue,
  userPatchNumber: number
): Promise<void> {
  const msb = (userPatchNumber / 128) | 0;
  const pc = (userPatchNumber | 0) % 128;
  await queue.requestNonDataCommand(
    // Command for writing Temporary patch data to User area
    pack7(0x0f000000),
    [msb, 0x00, pc, 0x7f],
    [pack7(0x0f000001), pack7(0x0f000002)]
  );

  // Notes on how the GR-55 handles this command (from the original source):
  // 1. The GR-55 sends a patch change message when the patch is saved, *before*
  //    sending the 0x0f000002 response. Our queue only cares about matching the
  //    response addresses, so this ordering doesn't affect us.
  // 2. The separate "Command for storing User data to internal memory" (writing
  //    0x01 to 0x0f000001) is not necessary for this flow.
}
