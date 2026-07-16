import { GR55_SYSEX_CONFIG } from "./deviceConfig";
import {
  ALL_DEVICES,
  BULK_DATA_TRANSFER_SIZE_PER_MESSAGE,
  GAP_BETWEEN_MESSAGES_MS,
  isValidChecksum,
  makeDataRequestMessage,
  makeDataSetMessage,
  makeRawDataRequestMessage,
  parseDataResponseMessage,
} from "./lib/RolandSysExProtocol";
import type { MIDIPortPair } from "./midiPort";

const REQUEST_TIMEOUT_MS = 5000;

type ReadResult = { address: number; valueBytes: Uint8Array };

type PendingRequest = {
  address: number;
  expectedLength: number | null;
  /**
   * The GR-55 won't serve a read that straddles certain internal struct
   * boundaries (e.g. Common/MFX) — instead of the requested address it
   * replies from the start of the next block. Bulk chunk reads opt in to
   * accepting that reply (trusting its self-reported address) rather than
   * timing out; other request kinds (writes, non-data commands) keep strict
   * address matching since they may have multiple genuinely distinct
   * addresses pending at once.
   */
  allowAddressMismatch: boolean;
  resolve: (result: ReadResult) => void;
  reject: (reason: unknown) => void;
};

type QueueTask = () => Promise<void>;

/**
 * Serializes all SysEx reads/writes to the GR-55 over one port pair. Writes
 * are always drained ahead of queued reads, matching the ordering used by the
 * gr55-remote reference (so a read never returns stale data with respect to a
 * write the user just triggered).
 */
export class GR55TransferQueue {
  private pending = new Set<PendingRequest>();
  private writeTasks: QueueTask[] = [];
  private readTasks: QueueTask[] = [];
  private draining = false;
  private readonly detachListener: () => void;

  private chunkRequestCount = 0;
  private chunkResponseWaitMs = 0;

  /** Diagnostic counters for measuring how much of a bulk transfer is spent waiting on the device vs. our own inter-message gap. */
  getTransferStats(): { chunkRequests: number; responseWaitMs: number } {
    return {
      chunkRequests: this.chunkRequestCount,
      responseWaitMs: this.chunkResponseWaitMs,
    };
  }

  resetTransferStats(): void {
    this.chunkRequestCount = 0;
    this.chunkResponseWaitMs = 0;
  }

  private readonly deviceId: number;

  constructor(private readonly ports: MIDIPortPair) {
    this.deviceId = ports.deviceId;
    const handler = (event: Event) =>
      this.handleMessage((event as MIDIMessageEvent).data ?? undefined);
    this.ports.input.addEventListener("midimessage", handler);
    this.detachListener = () =>
      this.ports.input.removeEventListener("midimessage", handler);
  }

  dispose(): void {
    this.detachListener();
    for (const request of this.pending) {
      request.reject(new Error("Transfer queue disposed"));
    }
    this.pending.clear();
    this.writeTasks = [];
    this.readTasks = [];
  }

  private handleMessage(data: Uint8Array | undefined): void {
    if (!data) {
      return;
    }
    console.log(
      "[gr55-debug] raw incoming:",
      Array.from(data)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ")
    );
    const parsed = parseDataResponseMessage(GR55_SYSEX_CONFIG, data);
    if (!parsed) {
      console.log("[gr55-debug] did not parse as a data-response message");
      return;
    }
    if (!isValidChecksum(parsed)) {
      console.log("[gr55-debug] checksum invalid for parsed message:", parsed);
      return;
    }
    console.log(
      "[gr55-debug] parsed response deviceId:",
      parsed.deviceId,
      "address:",
      parsed.address.toString(16),
      "dataLength:",
      parsed.valueBytes.length,
      "our deviceId:",
      this.deviceId
    );
    if (this.deviceId !== ALL_DEVICES && parsed.deviceId !== this.deviceId) {
      return;
    }
    let matched = false;
    for (const request of this.pending) {
      if (
        parsed.address === request.address &&
        (request.expectedLength == null ||
          parsed.address + parsed.valueBytes.length ===
            request.address + request.expectedLength)
      ) {
        matched = true;
        request.resolve({
          address: parsed.address,
          valueBytes: parsed.valueBytes as Uint8Array,
        });
        this.pending.delete(request);
      }
    }
    if (!matched) {
      for (const request of this.pending) {
        if (request.allowAddressMismatch && parsed.address > request.address) {
          console.log(
            "[gr55-debug] accepting block-boundary redirect for pending request at",
            request.address.toString(16),
            "-> device replied from",
            parsed.address.toString(16)
          );
          matched = true;
          request.resolve({
            address: parsed.address,
            valueBytes: parsed.valueBytes as Uint8Array,
          });
          this.pending.delete(request);
          break;
        }
      }
    }
    if (!matched) {
      console.log(
        "[gr55-debug] no pending request matched this response; pending:",
        Array.from(this.pending).map((r) => ({
          address: r.address.toString(16),
          expectedLength: r.expectedLength,
        }))
      );
    }
  }

  private waitFor(
    address: number,
    expectedLength: number | null,
    allowAddressMismatch = false
  ): Promise<ReadResult> {
    return new Promise((resolve, reject) => {
      const request: PendingRequest = {
        address,
        expectedLength,
        allowAddressMismatch,
        resolve,
        reject,
      };
      this.pending.add(request);
      setTimeout(() => {
        if (this.pending.delete(request)) {
          reject(
            new Error(
              `Request for address 0x${address.toString(16)} timed out`
            )
          );
        }
      }, REQUEST_TIMEOUT_MS);
    });
  }

  private enqueue<T>(task: () => Promise<T>, lane: "write" | "read"): Promise<T> {
    return new Promise((resolve, reject) => {
      const wrapped: QueueTask = async () => {
        try {
          resolve(await task());
        } catch (e) {
          reject(e);
        }
      };
      (lane === "write" ? this.writeTasks : this.readTasks).push(wrapped);
      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) {
      return;
    }
    this.draining = true;
    try {
      let task: QueueTask | undefined;
      while ((task = this.writeTasks.shift() ?? this.readTasks.shift())) {
        await task();
      }
    } finally {
      this.draining = false;
    }
  }

  /**
   * RQ1 read of `length` packed data bytes at `address`, chunked to stay
   * within BULK_DATA_TRANSFER_SIZE_PER_MESSAGE. The GR-55 doesn't always
   * honor the requested chunk exactly: it may return fewer bytes than asked,
   * and it refuses to serve a read that straddles certain internal struct
   * boundaries (e.g. Common/MFX), instead replying from the start of the
   * next block. Rather than assuming the response starts/ends where we
   * asked, this places each response at its own self-reported address and
   * continues from there — which also means any un-servable gap right
   * before a boundary is simply skipped (left as zeros) instead of stalling.
   */
  async requestRaw(address: number, length: number): Promise<Uint8Array> {
    const result = new Uint8Array(length);
    let offset = 0;
    while (offset < length) {
      const chunkLength = Math.min(
        BULK_DATA_TRANSFER_SIZE_PER_MESSAGE,
        length - offset
      );
      const response = await this.requestChunk(address + offset, chunkLength);
      const replyOffset = response.address - address;
      if (replyOffset < offset || replyOffset >= length) {
        throw new Error(
          `Unexpected reply address 0x${response.address.toString(16)} while reading 0x${address.toString(16)} (length ${length})`
        );
      }
      const usableLength = Math.min(
        response.valueBytes.length,
        length - replyOffset
      );
      result.set(response.valueBytes.subarray(0, usableLength), replyOffset);
      offset = replyOffset + usableLength;
    }
    return result;
  }

  private requestChunk(address: number, length: number): Promise<ReadResult> {
    return this.enqueue(async () => {
      const message = makeDataRequestMessage(
        GR55_SYSEX_CONFIG,
        this.deviceId,
        address,
        length
      );
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        // The GR-55 doesn't always honor the requested chunk length exactly
        // (observed returning fewer bytes than asked, or redirecting to the
        // next struct boundary) — match loosely and let the caller resolve
        // the real address/length from the response itself.
        const responsePromise = this.waitFor(address, null, true);
        console.log(
          "[gr55-debug] sending RQ1 deviceId:",
          this.deviceId,
          "address:",
          address.toString(16),
          attempt > 1 ? `(attempt ${attempt})` : "",
          "bytes:",
          message.map((b) => b.toString(16).padStart(2, "0")).join(" ")
        );
        const sentAt = performance.now();
        this.ports.output.send(message);
        try {
          const result = await responsePromise;
          this.chunkRequestCount++;
          this.chunkResponseWaitMs += performance.now() - sentAt;
          await delay(GAP_BETWEEN_MESSAGES_MS);
          return result;
        } catch (e) {
          if (attempt === maxAttempts) {
            throw e;
          }
          console.log(
            "[gr55-debug] RQ1 timed out, backing off before retry:",
            address.toString(16)
          );
          // Give any backlogged replies from the device/driver time to
          // drain before asking again, rather than piling on more traffic.
          await delay(750);
        }
      }
      throw new Error("unreachable");
    }, "read");
  }

  /** DT1 write of `valueBytes` at `address`, chunked to stay within BULK_DATA_TRANSFER_SIZE_PER_MESSAGE. Queued ahead of reads. */
  async writeRaw(address: number, valueBytes: Uint8Array): Promise<void> {
    const chunks: Array<{ chunkAddress: number; bytes: Uint8Array }> = [];
    if (valueBytes.length <= BULK_DATA_TRANSFER_SIZE_PER_MESSAGE) {
      chunks.push({ chunkAddress: address, bytes: valueBytes });
    } else {
      let offset = 0;
      while (offset < valueBytes.length) {
        const chunkLength = Math.min(
          BULK_DATA_TRANSFER_SIZE_PER_MESSAGE,
          valueBytes.length - offset
        );
        chunks.push({
          chunkAddress: address + offset,
          bytes: valueBytes.subarray(offset, offset + chunkLength),
        });
        offset += chunkLength;
      }
    }
    await this.enqueue(async () => {
      for (const chunk of chunks) {
        this.ports.output.send(
          makeDataSetMessage(
            GR55_SYSEX_CONFIG,
            this.deviceId,
            chunk.chunkAddress,
            chunk.bytes
          )
        );
        await delay(GAP_BETWEEN_MESSAGES_MS);
      }
    }, "write");
  }

  /** Sends a non-data command (e.g. the temp->user save command) and awaits one or more response addresses. */
  async requestNonDataCommand(
    address: number,
    args: readonly number[] = [],
    responseAddresses: readonly number[] = [address]
  ): Promise<void> {
    await this.enqueue(async () => {
      const responsePromises = responseAddresses.map((responseAddress) =>
        this.waitFor(responseAddress, null)
      );
      this.ports.output.send(
        makeRawDataRequestMessage(GR55_SYSEX_CONFIG, this.deviceId, address, args)
      );
      await Promise.all(responsePromises);
      await delay(GAP_BETWEEN_MESSAGES_MS);
    }, "write");
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
