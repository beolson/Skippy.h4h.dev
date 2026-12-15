import type { Change, Commit, DiffBase, SystemMap, TypeReference } from "@h4hkit/system-map/model";
import { Fragment, useEffect, useState } from "react";
import { parseDiff } from "./diff-modal";
import { Modal } from "./modal";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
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

interface CodeLine {
  readonly kind: "context" | "added" | "removed";
  readonly number: number;
  readonly text: string;
}

/**
 * A declaration's lines with what changed since the base commit set in among them: lines the
 * diff adds are marked, and the lines it removes come back just before the line that replaced
 * them, numbered as they were.
 */
const inline = (
  source: string,
  start: number,
  change: Change | undefined,
  diff: string | undefined,
): Array<CodeLine> => {
  const lines = source.split("\n");
  if (change === "added" || change === "removed") {
    return lines.map((text, index) => ({ kind: change, number: start + index, text }));
  }
  const added = new Set<number>();
  const removedBefore = new Map<number, Array<CodeLine>>();
  for (const line of diff ? parseDiff(diff) : []) {
    if (line.kind === "added" && line.new !== undefined) added.add(line.new);
    if (line.kind === "removed" && line.old !== undefined && line.next !== undefined) {
      const before = removedBefore.get(line.next) ?? [];
      before.push({ kind: "removed", number: line.old, text: line.text.slice(1) });
      removedBefore.set(line.next, before);
    }
  }
  return lines.flatMap((text, index) => {
    const number = start + index;
    return [
      ...(removedBefore.get(number) ?? []),
      { kind: added.has(number) ? "added" : "context", number, text } as const,
    ];
  });
};

const marker: Record<CodeLine["kind"], string> = { added: "+", removed: "-", context: " " };

/**
 * The source of a workspace type, contract or implementation. Names inside it that are workspace
 * types open in turn; Back returns along the way you came. When comparing with a commit, what
 * changed since then is shown in place, as a diff.
 */
export const SourceModal = ({
  map,
  trail,
  change,
  base,
  changedFiles,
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
  /** The commit or design compared with, if any. */
  base?: DiffBase | undefined;
  /** The files that changed since `base`. */
  changedFiles?: ReadonlySet<string> | undefined;
  onOpen: (type: string) => void;
  onBack: () => void;
  /** Shows the diff of a whole file. */
  onDiff?: ((file: string) => void) | undefined;
  onClose: () => void;
}) => {
  const type = map.types?.find((each) => each.id === trail[trail.length - 1]);
  const previous = map.types?.find((each) => each.id === trail[trail.length - 2]);
  const commit = base?.kind === "commit" ? base.commit : undefined;
  const fileDiffs = useFileDiffs(
    commit,
    change === "changed"
      ? (type?.declarations ?? [])
          .map((each) => each.file)
          .filter((file) => changedFiles?.has(file))
      : [],
  );
  const designDiff = useDesignDiff(
    base?.kind === "design" && change === "changed" ? base.design.file : undefined,
    type?.id,
  );
  // A design gives a changed type one declaration: its diff is that declaration's.
  const diffs =
    designDiff === undefined
      ? fileDiffs
      : new Map((type?.declarations ?? []).map((each) => [each.file, designDiff]));
  return (
    <Modal
      title={
        <>
          {type?.name ?? "Unknown type"} <ChangeBadge change={change} />
        </>
      }
      subtitle={
        base && change
          ? `${type?.package ?? ""}: ${change} ${base.kind === "commit" ? `since ${base.commit.short}` : "by the design"}`
          : type?.package
      }
      label={type ? `Source of ${type.name}` : "Source"}
      onClose={onClose}
      actions={
        previous && (
          <Button variant="outline" size="sm" onClick={onBack} title={`Back to ${previous.name}`}>
            <ArrowLeft />
            {previous.name}
          </Button>
        )
      }
    >
      {type?.declarations.map((declaration) => {
        const fileChanged = changedFiles?.has(declaration.file) ?? false;
        const lines = inline(
          declaration.source,
          declaration.line,
          change === "added" || change === "removed" ? change : undefined,
          change === "changed" ? diffs.get(declaration.file) : undefined,
        );
        return (
          <div key={`${declaration.file}:${declaration.line}`} className="source">
            <div className="section-title">
              <span className="where">
                {declaration.file}:{declaration.line}
              </span>
              {fileChanged && onDiff && (
                <button type="button" className="link" onClick={() => onDiff(declaration.file)}>
                  Whole file's diff
                </button>
              )}
            </div>
            <pre className={change ? "diff" : undefined}>
              {lines.map((line, index) => (
                <div key={index} className={change ? `diff-line ${line.kind}` : "source-line"}>
                  <span className="line-number">{line.number}</span>
                  {change && <span className="diff-marker">{marker[line.kind]}</span>}
                  <code>
                    {line.kind === "removed" ? (
                      line.text || " "
                    ) : (
                      <Linked text={line.text} references={type.references} onOpen={onOpen} />
                    )}
                  </code>
                </div>
              ))}
            </pre>
          </div>
        );
      })}
    </Modal>
  );
};

/** The diff of a type a design changes, from the code to the design. */
const useDesignDiff = (file: string | undefined, type: string | undefined) => {
  const [diff, setDiff] = useState<string>();
  useEffect(() => {
    setDiff(undefined);
    if (!file || !type) return;
    let live = true;
    const query = new URLSearchParams({ file, type });
    fetch(`/api/design-diff?${query.toString()}`)
      .then(async (response) => (response.ok ? response.text() : ""))
      .then((text) => live && setDiff(text))
      .catch(() => live && setDiff(""));
    return () => {
      live = false;
    };
  }, [file, type]);
  return diff;
};

/** The diffs of some files since `base`, fetched once each. */
const useFileDiffs = (base: Commit | undefined, files: ReadonlyArray<string>) => {
  const [diffs, setDiffs] = useState<ReadonlyMap<string, string>>(new Map());
  const key = files.join("\n");
  useEffect(() => {
    if (!base || !key) {
      setDiffs(new Map());
      return;
    }
    let live = true;
    Promise.all(
      key.split("\n").map(async (file) => {
        const query = new URLSearchParams({ base: base.sha, file });
        const response = await fetch(`/api/diff?${query.toString()}`);
        return [file, response.ok ? await response.text() : ""] as const;
      }),
    )
      .then((pairs) => live && setDiffs(new Map(pairs)))
      .catch(() => live && setDiffs(new Map()));
    return () => {
      live = false;
    };
  }, [base, key]);
  return diffs;
};
