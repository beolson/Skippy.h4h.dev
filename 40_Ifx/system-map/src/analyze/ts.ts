/**
 * The only file that talks to the TypeScript 7 compiler API (`typescript/unstable/*`). That API is
 * marked unstable, so keep every use of it here.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { type Identifier, type Node, type SourceFile, SyntaxKind } from "typescript/unstable/ast";
import * as is from "typescript/unstable/ast/is";
import {
  API,
  type NodeHandle,
  type Project,
  type Snapshot,
  SymbolFlags,
} from "typescript/unstable/sync";

export { is, SyntaxKind };
export type { Identifier, Node, SourceFile };

/** A symbol, after following imports and re-exports to where it is declared. */
export interface Resolved {
  readonly name: string;
  /** `<file>#<node index>` for each declaration: equal keys mean the same declaration. */
  readonly keys: ReadonlyArray<string>;
  readonly declarations: ReadonlyArray<NodeHandle>;
}

export interface PackageInfo {
  readonly name: string;
  readonly dir: string;
}

// `__fixtures__` holds test workspaces, which must not show up in a real one.
export const skippedFolders = new Set([
  "node_modules",
  "dist",
  ".output",
  ".git",
  ".aspire",
  "coverage",
  "__fixtures__",
]);

/** Every `tsconfig.json` under `root`, outside build output and dependencies. */
const findConfigs = (root: string): Array<string> => {
  const found: Array<string> = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skippedFolders.has(entry.name) && !entry.name.startsWith(".")) {
          walk(join(dir, entry.name));
        }
      } else if (entry.name === "tsconfig.json") {
        found.push(join(dir, entry.name));
      }
    }
  };
  walk(root);
  return found;
};

const isSourceFile = (file: string) =>
  /\.(ts|tsx|mts|cts)$/.test(file) &&
  !/\.d\.[mc]?ts$/.test(file) &&
  !file.split(/[\\/]/).some((part) => skippedFolders.has(part));

/** Test files hold stand-ins for real services, which would show up as implementations. */
const isTestFile = (file: string) => /\.(test|spec)\.[mc]?tsx?$/.test(file);

const handleKey = (handle: NodeHandle) => `${handle.path}#${handle.index}`;

/**
 * A workspace opened in the TypeScript 7 language server: every project under `root`, with each
 * source file's identifiers resolved to their declarations.
 */
export class Workspace {
  readonly root: string;
  readonly files: ReadonlyArray<SourceFile>;
  private readonly api: API;
  private readonly snapshot: Snapshot;
  private readonly projectOf = new Map<string, Project>();
  private readonly resolvedOf = new Map<Node, Resolved>();
  private readonly packages = new Map<string, PackageInfo | undefined>();
  private readonly nodeOfKey = new Map<string, Node | undefined>();

  constructor(root: string) {
    this.root = realpathSync(root);
    this.api = new API({ cwd: this.root });
    this.snapshot = this.api.updateSnapshot({ openProjects: findConfigs(this.root) });

    const files: Array<SourceFile> = [];
    for (const project of this.snapshot.getProjects()) {
      for (const fileName of project.program.getSourceFileNames()) {
        if (
          this.projectOf.has(fileName) ||
          !isSourceFile(relative(this.root, fileName)) ||
          isTestFile(fileName)
        ) {
          continue;
        }
        if (!fileName.startsWith(this.root + sep) && !fileName.startsWith(`${this.root}/`))
          continue;
        const owner = this.snapshot.getDefaultProjectForFile(fileName) ?? project;
        const sourceFile = owner.program.getSourceFile(fileName);
        if (!sourceFile) continue;
        this.projectOf.set(fileName, owner);
        files.push(sourceFile);
      }
    }
    files.sort((a, b) => a.fileName.localeCompare(b.fileName));
    this.files = files;
    for (const file of files) this.resolveFile(file);
  }

  close() {
    this.api.close();
  }

  /** Resolves every identifier in the file in one request. */
  private resolveFile(file: SourceFile) {
    const project = this.projectOf.get(file.fileName);
    if (!project) return;
    const identifiers: Array<Identifier> = [];
    const visit = (node: Node) => {
      if (is.isIdentifier(node)) identifiers.push(node);
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
    if (identifiers.length === 0) return;

    const symbols = project.checker.getSymbolAtLocation(identifiers);
    identifiers.forEach((identifier, i) => {
      let symbol = symbols[i];
      if (!symbol) return;
      if (symbol.flags & SymbolFlags.Alias) {
        try {
          symbol = project.checker.getAliasedSymbol(symbol);
        } catch {
          return;
        }
      }
      this.resolvedOf.set(identifier, {
        name: symbol.name,
        keys: symbol.declarations.map(handleKey),
        declarations: symbol.declarations,
      });
    });
  }

  /** What an identifier refers to, if the checker knows. */
  resolve(node: Node | undefined): Resolved | undefined {
    return node ? this.resolvedOf.get(node) : undefined;
  }

  /** The declaration key of a declaration's own name, such as a variable or class. */
  keyOf(name: Node | undefined): string | undefined {
    return this.resolve(name)?.keys[0];
  }

  /** The AST node of a declaration, in the project that holds it. */
  nodeOf(handle: NodeHandle): Node | undefined {
    const key = handleKey(handle);
    if (!this.nodeOfKey.has(key)) {
      const project =
        this.projectOf.get(handle.path) ?? this.snapshot.getDefaultProjectForFile(handle.path);
      let node: Node | undefined;
      try {
        node = handle.resolve(project);
      } catch {
        node = undefined;
      }
      this.nodeOfKey.set(key, node);
    }
    return this.nodeOfKey.get(key);
  }

  /** Whether a file belongs to the analyzed workspace (and so was resolved). */
  isWorkspaceFile(fileName: string) {
    return this.projectOf.has(fileName);
  }

  /** The nearest package.json above a file. */
  packageOf(fileName: string): PackageInfo | undefined {
    let dir = dirname(fileName);
    const visited: Array<string> = [];
    let found: PackageInfo | undefined;
    for (;;) {
      if (this.packages.has(dir)) {
        found = this.packages.get(dir);
        break;
      }
      visited.push(dir);
      const manifest = join(dir, "package.json");
      if (existsSync(manifest)) {
        try {
          const { name } = JSON.parse(readFileSync(manifest, "utf8")) as { name?: string };
          if (name) {
            found = { name, dir };
            break;
          }
        } catch {
          // An unreadable manifest: keep looking above it.
        }
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    for (const each of visited) this.packages.set(each, found);
    return found;
  }

  /** A path relative to the root, with forward slashes, for output. */
  relative(fileName: string) {
    return relative(this.root, fileName).split(sep).join("/");
  }

  /** Where a node is, for output. */
  locate(node: Node): { file: string; line: number } {
    const file = node.getSourceFile();
    return {
      file: this.relative(file.fileName),
      line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
    };
  }
}
