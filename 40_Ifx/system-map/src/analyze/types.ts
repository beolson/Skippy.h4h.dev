import type * as M from "../model";
import { fingerprint } from "./fingerprint";
import { is, type Node, type Workspace } from "./ts";

/**
 * The top-level statement that declares a name, if it is one a reader would want to open: a class,
 * interface, type alias, enum, module-level variable, or a static property of a top-level class
 * (`static layer = …`). Parameters, other properties and locals are not.
 */
const statementOf = (declaration: Node): Node | undefined => {
  if (
    is.isClassDeclaration(declaration) ||
    is.isInterfaceDeclaration(declaration) ||
    is.isTypeAliasDeclaration(declaration) ||
    is.isEnumDeclaration(declaration)
  ) {
    return is.isSourceFile(declaration.parent) ? declaration : undefined;
  }
  if (is.isPropertyDeclaration(declaration)) {
    const owner = declaration.parent;
    return is.isClassDeclaration(owner) && is.isSourceFile(owner.parent) ? declaration : undefined;
  }
  if (is.isVariableDeclaration(declaration)) {
    const statement = declaration.parent.parent;
    return is.isVariableDeclarationList(declaration.parent) &&
      is.isVariableStatement(statement) &&
      is.isSourceFile(statement.parent)
      ? statement
      : undefined;
  }
  return undefined;
};

/**
 * Collects the workspace's own types that contracts name, with their source, so the UI can show
 * the code behind a signature. Types from dependencies (`string`, Effect's types) are left out.
 */
export class TypeSources {
  private readonly types = new Map<string, M.TypeSource | "pending">();
  /** Declaration key → the type's id, `<file>#<name>`, which stays the same across commits. */
  private readonly ids = new Map<string, string | undefined>();

  /** `framework` is the ifx package: its own types (`Contract`, `Job`…) are plumbing, not links. */
  constructor(
    private readonly workspace: Workspace,
    private readonly framework: string,
  ) {}

  /** The workspace types named anywhere inside `node`, registering each (and what it names). */
  referencesIn(node: Node, exclude?: string): Array<M.TypeReference> {
    const references: Array<M.TypeReference> = [];
    const seen = new Set<string>();
    const visit = (current: Node) => {
      if (is.isIdentifier(current)) {
        const id = this.register(current, false);
        if (id && id !== exclude && !seen.has(id)) {
          seen.add(id);
          references.push({ name: current.text, type: id });
        }
      }
      current.forEachChild(visit);
    };
    visit(node);
    return references;
  }

  /**
   * Registers the type a name refers to; its id, or undefined if it isn't one of ours. The
   * framework's types are only registered when asked for by name, as for the `QueueUtility` contract.
   */
  register(name: Node, framework = true): string | undefined {
    const resolved = this.workspace.resolve(name);
    if (!resolved) return undefined;
    const key = resolved.keys[0];
    if (key && this.ids.has(key)) {
      const known = this.ids.get(key);
      const type = known && this.types.get(known);
      const ifx = type && type !== "pending" && type.package === this.framework;
      return ifx && !framework ? undefined : known;
    }
    const statements: Array<Node> = [];
    for (const handle of resolved.declarations) {
      if (!this.workspace.isWorkspaceFile(handle.path)) continue;
      const declaration = this.workspace.nodeOf(handle);
      const statement = declaration && statementOf(declaration);
      if (statement && !statements.includes(statement)) statements.push(statement);
    }
    if (!key || statements.length === 0) return undefined;
    const owner = this.workspace.packageOf(statements[0]?.getSourceFile().fileName ?? "")?.name;
    if (!framework && owner === this.framework) return undefined;
    const id = `${this.workspace.relative(statements[0]?.getSourceFile().fileName ?? "")}#${resolved.name}`;
    this.ids.set(key, id);

    this.types.set(id, "pending");
    statements.sort((a, b) =>
      a.getSourceFile().fileName === b.getSourceFile().fileName
        ? a.pos - b.pos
        : a.getSourceFile().fileName.localeCompare(b.getSourceFile().fileName),
    );
    const declarations = statements.map((statement) => {
      const file = statement.getSourceFile();
      const start = statement.getStart(file, true);
      return {
        file: this.workspace.relative(file.fileName),
        line: file.getLineAndCharacterOfPosition(start).line + 1,
        source: file.text.slice(start, statement.end),
      };
    });
    const references: Array<M.TypeReference> = [];
    for (const statement of statements) {
      for (const reference of this.referencesIn(statement, id)) {
        if (!references.some((each) => each.type === reference.type)) references.push(reference);
      }
    }
    const first = declarations[0] as (typeof declarations)[number];
    this.types.set(id, {
      id,
      name: resolved.name,
      package: owner ?? "",
      file: first.file,
      line: first.line,
      declarations,
      references,
      fingerprint: fingerprint(...declarations.map((each) => each.source)),
    });
    return id;
  }

  /** Marks a registered source as a contract or an implementation rather than a data type. */
  mark(id: string, role: NonNullable<M.TypeSource["role"]>) {
    const type = this.types.get(id);
    if (type && type !== "pending") this.types.set(id, { ...type, role });
  }

  all(): Array<M.TypeSource> {
    return [...this.types.values()]
      .filter((each): each is M.TypeSource => each !== "pending")
      .sort((a, b) => a.id.localeCompare(b.id));
  }
}
