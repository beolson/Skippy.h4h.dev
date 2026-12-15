import type { ServiceKind } from "./model";

/** The kinds whose services are grouped in modules, with the suffix of a module's name. */
const moduleSuffix: Partial<Record<ServiceKind, string>> = {
  manager: "-manager",
  "resource-access": "-access",
};

/**
 * A service's name and, for a manager or a ResourceAccess, its module, from its contract key. A
 * module groups services: `…/account-manager/members` is the `members` service of the
 * `account-manager` module, named `account-manager/members`. A module with one service names it
 * after the module alone: `…/startup-manager` is the `startup-manager` module's only service.
 */
export const serviceNaming = (
  id: string,
  kind: ServiceKind,
): { readonly name: string; readonly module?: string } => {
  const parts = id.split("/");
  const last = parts.at(-1) ?? id;
  const suffix = moduleSuffix[kind];
  if (suffix === undefined) return { name: last };
  const before = parts.at(-2);
  if (before?.endsWith(suffix) && !last.endsWith(suffix)) {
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
 * and a module's service `AccountManagerMembers` → `<package>/account-manager/members`.
 */
export const serviceKey = (packageName: string, className: string, kind?: ServiceKind) => {
  const name = kebab(className);
  const suffix = kind ? moduleSuffix[kind] : undefined;
  const service = suffix ? new RegExp(`^([a-z]+${suffix})-([a-z]+)$`).exec(name) : null;
  return `${packageName}/${service ? `${service[1]}/${service[2]}` : name}`;
};
