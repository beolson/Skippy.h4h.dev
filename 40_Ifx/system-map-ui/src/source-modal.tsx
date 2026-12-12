import type { Change, SystemMap, TypeReference } from "@h4hkit/system-map/model";
import { Fragment } from "react";
import { Modal } from "./modal";
import { ChangeBadge } from "./nodes";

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
 * returns along the way you came. When comparing, a changed type can show its file's diff.
 */
export const SourceModal = ({
  map,
  trail,
  change,
  onOpen,
  onBack,
  onDiff,
  onClose,
}: {
  map: SystemMap;
  /** The types opened, the last one shown. */
  trail: ReadonlyArray<string>;
  /** What changed in the type shown, when comparing. */
  change?: Change | undefined;
  onOpen: (type: string) => void;
  onBack: () => void;
  /** Shows the diff of a file. */
  onDiff?: ((file: string) => void) | undefined;
  onClose: () => void;
}) => {
  const type = map.types?.find((each) => each.id === trail[trail.length - 1]);
  const previous = map.types?.find((each) => each.id === trail[trail.length - 2]);
  return (
    <Modal
      title={
        <>
          {type?.name ?? "Unknown type"} <ChangeBadge change={change} />
        </>
      }
      subtitle={type?.package}
      label={type ? `Source of ${type.name}` : "Source"}
      onClose={onClose}
      actions={
        previous && (
          <button type="button" onClick={onBack} title={`Back to ${previous.name}`}>
            ← {previous.name}
          </button>
        )
      }
    >
      {type?.declarations.map((declaration) => (
        <div key={`${declaration.file}:${declaration.line}`} className="source">
          <div className="section-title">
            <span className="where">
              {declaration.file}:{declaration.line}
            </span>
            {change === "changed" && onDiff && (
              <button type="button" className="link" onClick={() => onDiff(declaration.file)}>
                Show diff
              </button>
            )}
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
    </Modal>
  );
};
