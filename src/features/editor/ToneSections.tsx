import { useState } from "react";
import type {
  AtomReference,
  FieldDefinition,
  FieldType,
} from "../../gr55/lib/RolandAddressMap";
import { FieldList, type FieldChangeHandler } from "./PatchFields";
import "./ToneSections.css";

export type LeafNode = AtomReference<FieldDefinition<FieldType<any>>>;

/** A tier/card wrapper with a visual prominence level (see gr55-tone-ui-restructure-instructions.md). */
export function TierSection({
  title,
  prominence,
  children,
}: {
  title?: string;
  prominence: "primary" | "secondary";
  children: React.ReactNode;
}) {
  return (
    <section className={`gr55-tier gr55-tier--${prominence}`}>
      {title && <h3 className="gr55-tier__title">{title}</h3>}
      {children}
    </section>
  );
}

/**
 * One compact row of small vertical sliders, one per string, labeled 1..N
 * beneath. Used for String Level (PCM tiers, Modeling Common) rather than
 * six full-width labeled rows.
 */
export function StringLevelRow({
  label = "String Level",
  nodes,
  bytes,
  onChange,
}: {
  label?: string;
  nodes: readonly LeafNode[];
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  return (
    <div className="gr55-string-row">
      <div className="gr55-string-row__label">{label}</div>
      <div className="gr55-string-row__sliders">
        {nodes.map((node, i) => {
          const type = node.definition.type as FieldType<any> & {
            min: number;
            max: number;
            step?: number;
          };
          const value = type.decode(bytes, node.address, type.size) as number;
          return (
            <div className="gr55-string-slider" key={node.address}>
              <input
                type="range"
                className="gr55-string-slider__input"
                min={type.min}
                max={type.max}
                step={type.step || 1}
                value={value}
                onChange={(e) =>
                  onChange(node.address, type, Number(e.target.value))
                }
              />
              <span className="gr55-string-slider__number">{i + 1}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A single collapsible section with an arrow + title header. Local open state is owned by the caller. */
export function AccordionItem({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="gr55-accordion">
      <button
        type="button"
        className="gr55-accordion__header"
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="gr55-disclosure-arrow">{open ? "▾" : "▸"}</span>
        {title}
      </button>
      {open && <div className="gr55-accordion__body">{children}</div>}
    </div>
  );
}

export type AccordionSectionSpec = {
  key: string;
  title: string;
  nodes: readonly LeafNode[];
};

/**
 * A single-tier collapsed-by-default block (e.g. PCM Tier 4 "Sound Design")
 * containing several independent accordion sub-sections. A master toggle at
 * the top expands/collapses the whole tier as an entry point, separate from
 * the per-section accordions inside it. Multiple sections may be open at
 * once. All state is local/ephemeral (not persisted).
 */
export function CollapsibleTier({
  toggleLabel,
  sections,
  bytes,
  onChange,
}: {
  toggleLabel: string;
  sections: readonly AccordionSectionSpec[];
  bytes: Uint8Array;
  onChange: FieldChangeHandler;
}) {
  const [tierOpen, setTierOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());

  const toggleTier = () => {
    setTierOpen((open) => {
      if (open) {
        setOpenSections(new Set());
      }
      return !open;
    });
  };

  const toggleSection = (key: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <section className="gr55-tier gr55-tier--collapsible">
      <button
        type="button"
        className="gr55-collapsible-tier__toggle"
        onClick={toggleTier}
        aria-expanded={tierOpen}
      >
        <span className="gr55-disclosure-arrow">{tierOpen ? "▾" : "▸"}</span>
        {toggleLabel}
      </button>
      {tierOpen && (
        <div className="gr55-collapsible-tier__sections">
          {sections.map((section) => (
            <AccordionItem
              key={section.key}
              title={section.title}
              open={openSections.has(section.key)}
              onToggle={() => toggleSection(section.key)}
            >
              <FieldList nodes={section.nodes} bytes={bytes} onChange={onChange} />
            </AccordionItem>
          ))}
        </div>
      )}
    </section>
  );
}
