import {
  AsciiStringField,
  FieldDefinition,
  isBooleanField,
  isEnumField,
  isNumericField,
  ReservedField,
  StructDefinition,
  type AtomReference,
  type FieldType,
} from "../../gr55/lib/RolandAddressMap";
import "./PatchFields.css";

export type FieldChangeHandler = (
  address: number,
  fieldType: FieldType<any>,
  value: unknown
) => void;

/** Renders a single leaf field as a labeled control, chosen by its FieldType. */
export function FieldRow({
  node,
  bytes,
  onChange,
}: {
  node: AtomReference<FieldDefinition<FieldType<any>>>;
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  const def = node.definition;
  const type = def.type;

  if (type instanceof ReservedField) {
    return null;
  }

  let value: unknown;
  try {
    value = type.decode(bytes, node.address, type.size);
  } catch (e) {
    return (
      <label className="gr55-field gr55-field--error">
        <span>{def.description}</span>
        <span title={e instanceof Error ? e.message : String(e)}>
          (invalid value)
        </span>
      </label>
    );
  }

  if (isBooleanField(type)) {
    return (
      <label className="gr55-field gr55-field--boolean">
        <input
          type="checkbox"
          checked={value as boolean}
          onChange={(e) => onChange(node.address, type, e.target.checked)}
        />
        <span>{def.description}</span>
      </label>
    );
  }

  if (isEnumField(type)) {
    const labels = Object.values(type.labels) as string[];
    return (
      <label className="gr55-field">
        <span>{def.description}</span>
        <select
          value={String(value)}
          onChange={(e) => onChange(node.address, type, e.target.value)}
        >
          {labels.map((label) => (
            <option key={label} value={label}>
              {label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (isNumericField(type)) {
    const numeric = value as number;
    return (
      <label className="gr55-field">
        <span>{def.description}</span>
        <input
          type="number"
          min={type.min}
          max={type.max}
          step={type.step || 1}
          value={numeric}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (!Number.isNaN(n)) {
              onChange(node.address, type, n);
            }
          }}
        />
        <span className="gr55-field__formatted">{type.format(numeric)}</span>
      </label>
    );
  }

  if (type instanceof AsciiStringField) {
    return (
      <label className="gr55-field">
        <span>{def.description}</span>
        <input
          type="text"
          value={value as string}
          maxLength={type.size}
          onChange={(e) => onChange(node.address, type, e.target.value)}
        />
      </label>
    );
  }

  return null;
}

/**
 * Recursively renders every member of a struct node (from patchAddressesAt),
 * grouping nested structs into their own fieldset and leaf fields as rows.
 * `onlyKeys`, if given, restricts which direct members are rendered (used to
 * hide the parameter blocks of effect types other than the one selected).
 */
export function StructGroup({
  node,
  bytes,
  onChange,
  onlyKeys,
  title,
}: {
  node: AtomReference<StructDefinition<any>>;
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
  onlyKeys?: Set<string>;
  title?: string;
}) {
  const def = node.definition;
  const anyNode = node as unknown as Record<string, AtomReference<any>>;
  const keys = Object.keys(def.$).filter(
    (key) => !onlyKeys || onlyKeys.has(key)
  );

  return (
    <fieldset className="gr55-struct-group">
      <legend>{title ?? def.description}</legend>
      {keys.map((key) => {
        const child = anyNode[key];
        if (child.definition instanceof StructDefinition) {
          return <StructGroup key={key} node={child} bytes={bytes} onChange={onChange} />;
        }
        return <FieldRow key={key} node={child} bytes={bytes} onChange={onChange} />;
      })}
    </fieldset>
  );
}

/** Renders an explicit list of leaf fields (no struct grouping), in the given order. */
export function FieldList({
  nodes,
  bytes,
  onChange,
}: {
  nodes: AtomReference<FieldDefinition<FieldType<any>>>[];
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  return (
    <div className="gr55-field-list">
      {nodes.map((node) => (
        <FieldRow key={node.address} node={node} bytes={bytes} onChange={onChange} />
      ))}
    </div>
  );
}
