import type { ServiceKind } from "./model";

/**
 * A service's name and, for a manager, its module, from its contract key. A manager is a module of
 * services, one for each family of use cases: `…/account-manager/members` is the `members` service
 * of the `account-manager` module, named `account-manager/members`. A module with one service may
 * name it after the module alone: `…/startup-manager` is the `startup-manager` module's only service.
 */
export const serviceNaming = (
  id: string,
  kind: ServiceKind,
): { readonly name: string; readonly module?: string } => {
  const parts = id.split("/");
  const last = parts.at(-1) ?? id;
  if (kind !== "manager") return { name: last };
  const before = parts.at(-2);
  if (before?.endsWith("-manager") && !last.endsWith("-manager")) {
    return { name: `${before}/${last}`, module: before };
  }
  return { name: last, module: last };
};

/** `ReceiptManager` → `receipt-manager`. */
export const kebab = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();

/**
 * A new service's key, from its package and class: `ReceiptManager` → `<package>/receipt-manager`,
 * and a manager module's service `AccountManagerMembers` → `<package>/account-manager/members`.
 */
export const serviceKey = (packageName: string, className: string, kind?: ServiceKind) => {
  const name = kebab(className);
  const service = kind === "manager" ? /^([a-z]+-manager)-([a-z]+)$/.exec(name) : null;
  return `${packageName}/${service ? `${service[1]}/${service[2]}` : name}`;
};
