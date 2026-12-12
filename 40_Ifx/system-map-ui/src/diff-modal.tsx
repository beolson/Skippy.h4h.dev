import type { Commit } from "@h4hkit/system-map/model";
import { useEffect, useState } from "react";
import { Modal } from "./modal";

type DiffLine =
  | { kind: "header"; text: string }
  | { kind: "hunk"; text: string }
  | {
      kind: "context" | "added" | "removed";
      text: string;
      old?: number;
      new?: number;
      /** For a removed line: the new file's line it was removed before. */
      next?: number;
    }
  | { kind: "note"; text: string };

/** Reads a unified diff (`git diff`) into lines with old and new line numbers. */
export const parseDiff = (diff: string): Array<DiffLine> => {
  const lines: Array<DiffLine> = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  for (const text of diff.replace(/\n$/, "").split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      lines.push({ kind: "hunk", text });
    } else if (!inHunk || text.startsWith("diff --git")) {
      inHunk = false;
      lines.push({ kind: "header", text });
    } else if (text.startsWith("+")) {
      lines.push({ kind: "added", text, new: newLine++ });
    } else if (text.startsWith("-")) {
      lines.push({ kind: "removed", text, old: oldLine++, next: newLine });
    } else if (text.startsWith("\\")) {
      lines.push({ kind: "note", text });
    } else {
      lines.push({ kind: "context", text, old: oldLine++, new: newLine++ });
    }
  }
  return lines;
};

/** A unified diff, as `git diff` shows it, with old and new line numbers. */
export const DiffView = ({ diff }: { diff: string }) => (
  <pre className="diff">
    {parseDiff(diff).map((line, index) => (
      <div key={index} className={`diff-line ${line.kind}`}>
        <span className="line-number">{"old" in line ? line.old : ""}</span>
        <span className="line-number">{"new" in line ? line.new : ""}</span>
        <code>{line.text || " "}</code>
      </div>
    ))}
  </pre>
);

/** The diff of one file, from the base commit to the working tree. */
export const DiffModal = ({
  base,
  file,
  onClose,
}: {
  base: Commit;
  file: string;
  onClose: () => void;
}) => {
  const [diff, setDiff] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let live = true;
    setDiff(undefined);
    setError(undefined);
    const query = new URLSearchParams({ base: base.sha, file });
    fetch(`/api/diff?${query.toString()}`)
      .then(async (response) => {
        const text = await response.text();
        if (!live) return;
        if (response.ok) setDiff(text);
        else setError(text);
      })
      .catch((cause: unknown) => live && setError(String(cause)));
    return () => {
      live = false;
    };
  }, [base.sha, file]);
  return (
    <Modal
      title={file.split("/").pop()}
      subtitle={`${file}, since ${base.short}`}
      label={`Changes to ${file} since ${base.short}`}
      onClose={onClose}
    >
      {error && <div className="notice">{error}</div>}
      {!diff && !error && <p className="muted">Loading…</p>}
      {diff !== undefined &&
        (diff ? <DiffView diff={diff} /> : <p className="muted">No changes.</p>)}
    </Modal>
  );
};
