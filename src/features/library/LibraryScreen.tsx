import { useState, type DragEvent } from "react";
import { type LibraryRow, useLibrary } from "./libraryStore";
import "./LibraryScreen.css";

export function LibraryScreen() {
  const { state } = useLibrary();

  if (state.status === "disconnected" || state.status === "error") {
    return <ConnectPanel />;
  }
  if (state.status === "connecting" || state.status === "syncing") {
    return <SyncingPanel />;
  }
  return <LibraryTable />;
}

function ConnectPanel() {
  const { state, connect } = useLibrary();
  return (
    <div className="gr55-panel gr55-panel--center">
      <h1>GR-55 Patch Manager</h1>
      <p>Connect to your Roland GR-55 to load its 297 patch names.</p>
      {state.status === "error" && (
        <p className="gr55-error">{state.error}</p>
      )}
      <button className="gr55-button gr55-button--primary" onClick={connect}>
        Connect
      </button>
    </div>
  );
}

function SyncingPanel() {
  const { state } = useLibrary();
  const progress = state.syncProgress;
  const percent = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <div className="gr55-panel gr55-panel--center">
      <h1>Reading patch names&hellip;</h1>
      <p>
        {progress
          ? `${progress.done} / ${progress.total} patches`
          : "Connecting to the unit"}
      </p>
      <div className="gr55-progress">
        <div className="gr55-progress__bar" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function LibraryTable() {
  const { state, rows, write, disconnect, reorder, hasDefaultTemplate, clearDefault } =
    useLibrary();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [reordering, setReordering] = useState<{ count: number } | null>(null);

  const dirtyCount = state.dirty.size;

  function handleDragStart(e: DragEvent<HTMLTableRowElement>, index: number) {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = "move";
  }

  function handleDragOver(e: DragEvent<HTMLTableRowElement>) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }

  function handleDrop(e: DragEvent<HTMLTableRowElement>, targetIndex: number) {
    e.preventDefault();
    if (dragIndex != null && dragIndex !== targetIndex) {
      const count = Math.abs(targetIndex - dragIndex) + 1;
      setReordering({ count });
      reorder(dragIndex, targetIndex).finally(() => setReordering(null));
    }
    setDragIndex(null);
  }

  return (
    <div className="gr55-library">
      <header className="gr55-library__header">
        <h1>Patch Library</h1>
        {state.carry && (
          <span className="gr55-carry-badge">
            Clipboard: {state.carry.sourceLabel} &ldquo;{state.carry.sourceName}
            &rdquo;
          </span>
        )}
        <span className="gr55-default-badge">
          {hasDefaultTemplate ? (
            <>
              Default template: set
              <button className="gr55-link-button" onClick={clearDefault}>
                Clear
              </button>
            </>
          ) : (
            "Default template: not set — capture one from any row"
          )}
        </span>
        <div className="gr55-library__header-actions">
          <button
            className="gr55-button gr55-button--primary"
            disabled={dirtyCount === 0 || state.writing}
            onClick={write}
          >
            {state.writing
              ? "Writing…"
              : dirtyCount > 0
              ? `Write (${dirtyCount})`
              : "Write"}
          </button>
          <button className="gr55-button" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      </header>
      {state.error && <p className="gr55-error">{state.error}</p>}
      {reordering && <p>Loading {reordering.count} patches to reorder&hellip;</p>}
      <table className="gr55-table">
        <thead>
          <tr>
            <th aria-hidden="true"></th>
            <th>Slot</th>
            <th>Name</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <LibraryRowView
              key={row.slotIndex}
              row={row}
              onDragStart={(e) => handleDragStart(e, row.slotIndex)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, row.slotIndex)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LibraryRowView({
  row,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  row: LibraryRow;
  onDragStart: (e: DragEvent<HTMLTableRowElement>) => void;
  onDragOver: (e: DragEvent<HTMLTableRowElement>) => void;
  onDrop: (e: DragEvent<HTMLTableRowElement>) => void;
}) {
  const {
    state,
    hasDefaultTemplate,
    rename,
    duplicate,
    overwrite,
    newFromDefault,
    captureDefault,
    openEditor,
  } = useLibrary();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(row.name);

  const capturingThisRow = state.capturingDefault === row.slotIndex;
  const capturingAny = state.capturingDefault != null;

  function commitRename() {
    setEditing(false);
    if (draftName !== row.name) {
      rename(row.slotIndex, draftName);
    }
  }

  return (
    <tr
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={row.dirty ? "gr55-row gr55-row--dirty" : "gr55-row"}
    >
      <td className="gr55-drag-handle" title="Drag to reorder">
        &#8942;&#8942;
      </td>
      <td>{row.label}</td>
      <td>
        {editing ? (
          <input
            autoFocus
            className="gr55-name-input"
            value={draftName}
            maxLength={16}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setDraftName(row.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            className="gr55-name-button"
            onClick={() => {
              setDraftName(row.name);
              setEditing(true);
            }}
          >
            {row.name || <em>(empty)</em>}
            {row.dirty && <span className="gr55-dirty-dot" title="Unsaved changes" />}
          </button>
        )}
      </td>
      <td className="gr55-actions">
        <button
          className="gr55-button gr55-button--small"
          disabled={row.loading}
          onClick={() => openEditor(row.slotIndex)}
        >
          {row.loading ? "Loading…" : "Edit"}
        </button>
        <button
          className="gr55-button gr55-button--small"
          disabled={row.loading}
          onClick={() => duplicate(row.slotIndex)}
        >
          {row.loading ? "Loading…" : "Duplicate"}
        </button>
        <button
          className="gr55-button gr55-button--small"
          disabled={!state.carry}
          onClick={() => overwrite(row.slotIndex)}
          title={state.carry ? undefined : "Duplicate a patch first"}
        >
          Overwrite
        </button>
        <button
          className="gr55-button gr55-button--small"
          disabled={!hasDefaultTemplate}
          onClick={() => newFromDefault(row.slotIndex)}
          title={hasDefaultTemplate ? undefined : "Capture a default template first"}
        >
          New
        </button>
        <button
          className="gr55-button gr55-button--small"
          disabled={capturingAny}
          onClick={() => captureDefault(row.slotIndex)}
          title="Read this slot from the unit and use it as the default template for New"
        >
          {capturingThisRow ? "Capturing…" : "Capture Default"}
        </button>
      </td>
    </tr>
  );
}
