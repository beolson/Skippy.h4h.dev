import type { SystemMap, TypeReference } from "@h4hkit/system-map/model";
import { Fragment, useEffect } from "react";

/**
 * Text with the names in `references` turned into links that open those types' source. Maps from
 * an older `system-map` carry no references, and show as plain text.
 */
export const Linked = ({
  text,
  references = [],
  onOpen,
}: {
  text: string;
  references?: ReadonlyArray<TypeReference> | undefined;
  onOpen: (type: string) => void;
}) => {
  const byName = new Map(references.map((each) => [each.name, each.type]));
  if (byName.size === 0) return <>{text}</>;
  // Split on identifiers, keeping them, so each can be checked against the references.
  const parts = text.split(/([A-Za-z_$][\w$]*)/);
  return (
    <>
      {parts.map((part, index) => {
        const type = byName.get(part);
        // An identifier straight after a dot is a member (`Welcome.Type`), not the type itself.
        const member = parts[index - 1]?.endsWith(".");
        return type && !member ? (
          <button key={index} type="button" className="type-link" onClick={() => onOpen(type)}>
            {part}
          </button>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        );
      })}
    </>
  );
};

/**
 * The source of a workspace type. Names inside it that are workspace types open in turn; Back
 * returns along the way you came.
 */
export const SourceModal = ({
  map,
  trail,
  onOpen,
  onBack,
  onClose,
}: {
  map: SystemMap;
  /** The types opened, the last one shown. */
  trail: ReadonlyArray<string>;
  onOpen: (type: string) => void;
  onBack: () => void;
  onClose: () => void;
}) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const type = map.types?.find((each) => each.id === trail[trail.length - 1]);
  const previous = map.types?.find((each) => each.id === trail[trail.length - 2]);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={type ? `Source of ${type.name}` : "Source"}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          {previous && (
            <button type="button" onClick={onBack} title={`Back to ${previous.name}`}>
              ← {previous.name}
            </button>
          )}
          <div className="modal-title">
            <h2>{type?.name ?? "Unknown type"}</h2>
            {type && <span className="muted">{type.package}</span>}
          </div>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {type?.declarations.map((declaration) => (
          <div key={`${declaration.file}:${declaration.line}`} className="source">
            <div className="where">
              {declaration.file}:{declaration.line}
            </div>
            <pre>
              {declaration.source.split("\n").map((line, index) => (
                <div key={index} className="source-line">
                  <span className="line-number">{declaration.line + index}</span>
                  <code>
                    <Linked text={line} references={type.references} onOpen={onOpen} />
                  </code>
                </div>
              ))}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
};
