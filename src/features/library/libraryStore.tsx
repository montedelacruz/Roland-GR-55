import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from "react";
import {
  decodePatchName,
  encodePatchName,
  gr55,
  slotByIndex,
  USER_PATCH_COUNT,
} from "../../gr55";
import type { FieldType } from "../../gr55/lib/RolandAddressMap";

export type ConnectionStatus =
  | "disconnected"
  | "connecting"
  | "syncing"
  | "ready"
  | "error";

export type CarryClipboard = {
  sourceIndex: number;
  sourceLabel: string;
  sourceName: string;
  bytes: Uint8Array;
};

export type LibraryRow = {
  slotIndex: number;
  label: string;
  name: string;
  dirty: boolean;
  loading: boolean;
};

type LibraryState = {
  status: ConnectionStatus;
  error: string | undefined;
  syncProgress: { done: number; total: number } | undefined;
  names: string[];
  patches: (Uint8Array | undefined)[];
  lastSynced: (Uint8Array | undefined)[];
  dirty: Set<number>;
  loading: Set<number>;
  carry: CarryClipboard | undefined;
  writing: boolean;
  hasDefaultTemplate: boolean;
  capturingDefault: number | undefined;
  editingSlot: number | undefined;
};

function createInitialState(): LibraryState {
  return {
    status: "disconnected",
    error: undefined,
    syncProgress: undefined,
    names: new Array(USER_PATCH_COUNT).fill(""),
    patches: new Array(USER_PATCH_COUNT).fill(undefined),
    lastSynced: new Array(USER_PATCH_COUNT).fill(undefined),
    dirty: new Set(),
    loading: new Set(),
    carry: undefined,
    writing: false,
    hasDefaultTemplate: gr55.hasDefaultTemplate(),
    capturingDefault: undefined,
    editingSlot: undefined,
  };
}

type Action =
  | { type: "connect-start" }
  | { type: "connect-error"; message: string }
  | { type: "sync-progress"; done: number; total: number }
  | { type: "sync-names-complete"; names: Map<number, string> }
  | { type: "load-start"; slotIndex: number }
  | { type: "load-success"; slotIndex: number; bytes: Uint8Array }
  | { type: "load-error"; slotIndex: number; message: string }
  | { type: "rename"; slotIndex: number; name: string }
  | { type: "duplicate"; sourceIndex: number }
  | { type: "overwrite"; targetIndex: number }
  | { type: "new-from-default"; targetIndex: number; template: Uint8Array }
  | { type: "reorder"; fromIndex: number; toIndex: number }
  | { type: "write-start" }
  | { type: "write-success"; indices: number[] }
  | { type: "write-error"; message: string }
  | { type: "capture-default-start"; slotIndex: number }
  | { type: "capture-default-success" }
  | { type: "capture-default-error"; message: string }
  | { type: "clear-default" }
  | { type: "open-editor"; slotIndex: number }
  | { type: "close-editor" }
  | {
      type: "set-field";
      slotIndex: number;
      address: number;
      fieldType: FieldType<any>;
      value: unknown;
    }
  | { type: "disconnect" };

/** Replaces the byte buffer at `index` and marks it dirty. */
function setPatchAt(
  state: LibraryState,
  index: number,
  bytes: Uint8Array
): LibraryState {
  const patches = state.patches.slice();
  patches[index] = bytes;
  const dirty = new Set(state.dirty);
  dirty.add(index);
  return { ...state, patches, dirty };
}

function reducer(state: LibraryState, action: Action): LibraryState {
  switch (action.type) {
    case "connect-start":
      return { ...createInitialState(), status: "connecting" };

    case "connect-error":
      return { ...state, status: "error", error: action.message };

    case "sync-progress":
      return {
        ...state,
        status: "syncing",
        syncProgress: { done: action.done, total: action.total },
      };

    case "sync-names-complete": {
      const names = new Array<string>(USER_PATCH_COUNT).fill("");
      for (const [slotIndex, name] of action.names) {
        names[slotIndex] = name;
      }
      return {
        ...state,
        status: "ready",
        error: undefined,
        syncProgress: undefined,
        names,
      };
    }

    case "load-start": {
      if (state.status !== "ready") return state;
      const loading = new Set(state.loading);
      loading.add(action.slotIndex);
      return { ...state, loading };
    }

    case "load-success": {
      if (state.status !== "ready") return state;
      const patches = state.patches.slice();
      patches[action.slotIndex] = action.bytes;
      const lastSynced = state.lastSynced.slice();
      lastSynced[action.slotIndex] = action.bytes.slice();
      const loading = new Set(state.loading);
      loading.delete(action.slotIndex);
      return { ...state, patches, lastSynced, loading };
    }

    case "load-error": {
      if (state.status !== "ready") return state;
      const loading = new Set(state.loading);
      loading.delete(action.slotIndex);
      return { ...state, loading, error: action.message };
    }

    case "rename": {
      const current = state.patches[action.slotIndex];
      if (!current) {
        return state;
      }
      const bytes = current.slice();
      encodePatchName(bytes, action.name);
      return setPatchAt(state, action.slotIndex, bytes);
    }

    case "duplicate": {
      const bytes = state.patches[action.sourceIndex];
      if (!bytes) {
        return state;
      }
      const slot = slotByIndex(action.sourceIndex);
      return {
        ...state,
        carry: {
          sourceIndex: action.sourceIndex,
          sourceLabel: slot.label,
          sourceName: decodePatchName(bytes),
          bytes: bytes.slice(),
        },
      };
    }

    case "overwrite": {
      if (!state.carry) {
        return state;
      }
      return setPatchAt(state, action.targetIndex, state.carry.bytes.slice());
    }

    case "new-from-default":
      return setPatchAt(state, action.targetIndex, action.template.slice());

    case "reorder": {
      const { fromIndex, toIndex } = action;
      if (fromIndex === toIndex) {
        return state;
      }
      const patches = state.patches.slice();
      const [moved] = patches.splice(fromIndex, 1);
      patches.splice(toIndex, 0, moved);

      const lastSynced = state.lastSynced.slice();
      const [movedSynced] = lastSynced.splice(fromIndex, 1);
      lastSynced.splice(toIndex, 0, movedSynced);

      const lo = Math.min(fromIndex, toIndex);
      const hi = Math.max(fromIndex, toIndex);
      const dirty = new Set(state.dirty);
      for (let i = lo; i <= hi; i++) {
        dirty.add(i);
      }
      return { ...state, patches, lastSynced, dirty };
    }

    case "write-start":
      return { ...state, writing: true };

    case "write-success": {
      const lastSynced = state.lastSynced.slice();
      const dirty = new Set(state.dirty);
      for (const index of action.indices) {
        lastSynced[index] = state.patches[index];
        dirty.delete(index);
      }
      return { ...state, writing: false, lastSynced, dirty };
    }

    case "write-error":
      return { ...state, writing: false, error: action.message };

    case "capture-default-start":
      return { ...state, capturingDefault: action.slotIndex, error: undefined };

    case "capture-default-success":
      return { ...state, capturingDefault: undefined, hasDefaultTemplate: true };

    case "capture-default-error":
      return { ...state, capturingDefault: undefined, error: action.message };

    case "clear-default":
      return { ...state, hasDefaultTemplate: false };

    case "open-editor":
      return { ...state, editingSlot: action.slotIndex };

    case "close-editor":
      return { ...state, editingSlot: undefined };

    case "set-field": {
      const current = state.patches[action.slotIndex];
      if (!current) {
        return state;
      }
      const bytes = current.slice();
      action.fieldType.encode(
        action.value,
        bytes,
        action.address,
        action.fieldType.size
      );
      return setPatchAt(state, action.slotIndex, bytes);
    }

    case "disconnect":
      return createInitialState();

    default:
      return state;
  }
}

type LibraryContextValue = {
  state: LibraryState;
  rows: LibraryRow[];
  hasDefaultTemplate: boolean;
  connect: () => Promise<void>;
  ensureLoaded: (slotIndex: number) => Promise<Uint8Array>;
  rename: (slotIndex: number, name: string) => Promise<void>;
  duplicate: (sourceIndex: number) => Promise<void>;
  overwrite: (targetIndex: number) => void;
  newFromDefault: (targetIndex: number) => void;
  reorder: (fromIndex: number, toIndex: number) => Promise<void>;
  write: () => Promise<void>;
  captureDefault: (slotIndex: number) => Promise<void>;
  clearDefault: () => void;
  openEditor: (slotIndex: number) => void;
  closeEditor: () => void;
  setField: (
    slotIndex: number,
    address: number,
    fieldType: FieldType<any>,
    value: unknown
  ) => Promise<void>;
  disconnect: () => void;
};

const LibraryContext = createContext<LibraryContextValue | undefined>(
  undefined
);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const inFlightRef = useRef(new Map<number, Promise<Uint8Array>>());

  const connect = useCallback(async () => {
    dispatch({ type: "connect-start" });
    inFlightRef.current.clear();
    try {
      const pair = await gr55.autoConnect();
      if (!pair) {
        dispatch({
          type: "connect-error",
          message:
            "Couldn't find a GR-55 automatically. Check the cable and that the unit is powered on.",
        });
        return;
      }
      dispatch({ type: "sync-progress", done: 0, total: USER_PATCH_COUNT });
      const names = await gr55.readAllPatchNames((done, total) => {
        dispatch({ type: "sync-progress", done, total });
      });
      dispatch({ type: "sync-names-complete", names });
    } catch (e) {
      dispatch({
        type: "connect-error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, []);

  /**
   * The single on-demand fetch primitive: returns a slot's full byte buffer,
   * fetching it over MIDI only if it isn't already resident. Concurrent calls
   * for the same slot are deduped via inFlightRef and are also wire-safe by
   * construction (GR55TransferQueue serializes all reads/writes internally).
   */
  const ensureLoaded = useCallback(
    (slotIndex: number): Promise<Uint8Array> => {
      const cached = state.patches[slotIndex];
      if (cached) {
        return Promise.resolve(cached);
      }

      const existing = inFlightRef.current.get(slotIndex);
      if (existing) {
        return existing;
      }

      dispatch({ type: "load-start", slotIndex });
      const promise = gr55
        .readPatch(slotIndex)
        .then((bytes) => {
          dispatch({ type: "load-success", slotIndex, bytes });
          return bytes;
        })
        .catch((e) => {
          dispatch({
            type: "load-error",
            slotIndex,
            message: e instanceof Error ? e.message : String(e),
          });
          throw e;
        })
        .finally(() => {
          inFlightRef.current.delete(slotIndex);
        });
      inFlightRef.current.set(slotIndex, promise);
      return promise;
    },
    [state.patches]
  );

  const rename = useCallback(
    async (slotIndex: number, name: string) => {
      try {
        await ensureLoaded(slotIndex);
      } catch {
        return;
      }
      dispatch({ type: "rename", slotIndex, name });
    },
    [ensureLoaded]
  );

  const duplicate = useCallback(
    async (sourceIndex: number) => {
      try {
        await ensureLoaded(sourceIndex);
      } catch {
        return;
      }
      dispatch({ type: "duplicate", sourceIndex });
    },
    [ensureLoaded]
  );

  const overwrite = useCallback((targetIndex: number) => {
    dispatch({ type: "overwrite", targetIndex });
  }, []);

  const newFromDefault = useCallback((targetIndex: number) => {
    const template = gr55.getDefaultTemplate();
    if (!template) {
      dispatch({
        type: "write-error",
        message: "No default template has been captured yet.",
      });
      return;
    }
    dispatch({ type: "new-from-default", targetIndex, template });
  }, []);

  const reorder = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) {
        return;
      }
      const lo = Math.min(fromIndex, toIndex);
      const hi = Math.max(fromIndex, toIndex);
      const range = [];
      for (let i = lo; i <= hi; i++) {
        range.push(i);
      }
      try {
        await Promise.all(range.map(ensureLoaded));
      } catch {
        return;
      }
      dispatch({ type: "reorder", fromIndex, toIndex });
    },
    [ensureLoaded]
  );

  const write = useCallback(async () => {
    const indices = Array.from(state.dirty);
    if (indices.length === 0) {
      return;
    }
    dispatch({ type: "write-start" });
    try {
      const slots = new Map<number, Uint8Array>();
      for (const index of indices) {
        const bytes = state.patches[index];
        if (bytes) {
          slots.set(index, bytes);
        }
      }
      await gr55.writeChangedSlots(indices, slots);
      dispatch({ type: "write-success", indices });
    } catch (e) {
      dispatch({
        type: "write-error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, [state.dirty, state.patches]);

  const captureDefault = useCallback(async (slotIndex: number) => {
    dispatch({ type: "capture-default-start", slotIndex });
    try {
      await gr55.captureDefaultTemplate(slotIndex);
      dispatch({ type: "capture-default-success" });
    } catch (e) {
      dispatch({
        type: "capture-default-error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, []);

  const clearDefault = useCallback(() => {
    gr55.clearDefaultTemplate();
    dispatch({ type: "clear-default" });
  }, []);

  const openEditor = useCallback((slotIndex: number) => {
    dispatch({ type: "open-editor", slotIndex });
  }, []);

  const closeEditor = useCallback(() => {
    dispatch({ type: "close-editor" });
  }, []);

  const setField = useCallback(
    async (
      slotIndex: number,
      address: number,
      fieldType: FieldType<any>,
      value: unknown
    ) => {
      try {
        await ensureLoaded(slotIndex);
      } catch {
        return;
      }
      dispatch({ type: "set-field", slotIndex, address, fieldType, value });
    },
    [ensureLoaded]
  );

  const disconnect = useCallback(() => {
    gr55.disconnect();
    inFlightRef.current.clear();
    dispatch({ type: "disconnect" });
  }, []);

  const rows = useMemo<LibraryRow[]>(() => {
    return state.patches.map((bytes, slotIndex) => {
      const slot = slotByIndex(slotIndex);
      return {
        slotIndex,
        label: slot.label,
        name: bytes ? decodePatchName(bytes) : state.names[slotIndex] ?? "",
        dirty: state.dirty.has(slotIndex),
        loading: state.loading.has(slotIndex),
      };
    });
  }, [state.patches, state.dirty, state.names, state.loading]);

  const value = useMemo<LibraryContextValue>(
    () => ({
      state,
      rows,
      hasDefaultTemplate: state.hasDefaultTemplate,
      connect,
      ensureLoaded,
      rename,
      duplicate,
      overwrite,
      newFromDefault,
      reorder,
      write,
      captureDefault,
      clearDefault,
      openEditor,
      closeEditor,
      setField,
      disconnect,
    }),
    [
      state,
      rows,
      connect,
      ensureLoaded,
      rename,
      duplicate,
      overwrite,
      newFromDefault,
      reorder,
      write,
      captureDefault,
      clearDefault,
      openEditor,
      closeEditor,
      setField,
      disconnect,
    ]
  );

  return (
    <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
  );
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) {
    throw new Error("useLibrary must be used within a LibraryProvider");
  }
  return context;
}
