import type {
  Change,
  Client,
  CommitList,
  DesignEntry,
  Service,
  SystemDiff,
  SystemMap,
} from "@h4hkit/system-map/model";
import {
  Boxes,
  ChevronRight,
  ChevronsUpDown,
  Database,
  Eye,
  EyeOff,
  GitCompare,
  Network,
  Search,
} from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { designPrefix, useCaseChange } from "./changes";
import {
  type BoxKind,
  capitalized,
  hideKey,
  moduleChange,
  moduleOfNode,
  schemaOfNode,
  type ManagerModule,
  schemaName,
  schemaNodeId,
  serviceTitle,
  tablesIn,
} from "./graph";
import { ChangeBadge } from "./nodes";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenuAction,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@/components/ui/sidebar";

export type Tab = "services" | "schema";

/** A manager's operation: a use case. */
export interface UseCase {
  readonly manager: string;
  readonly operation: string;
}

/** What the "Compare with" switcher offers, and what it is set to. */
export interface Comparison {
  readonly list: CommitList | undefined;
  readonly designs: ReadonlyArray<DesignEntry>;
  /** A commit's sha, or a design's file after {@link designPrefix}; undefined for nothing. */
  readonly base: string | undefined;
  readonly busy: boolean;
  readonly onChange: (base: string | undefined) => void;
}

const subjectLength = 48;
const short = (text: string) =>
  text.length > subjectLength ? `${text.slice(0, subjectLength - 1)}…` : text;

/** The value of the "nothing" choice, since a menu's value can't be undefined. */
const none = "none";

/**
 * The switcher at the top of the sidebar: the map, and what it is compared with: nothing, a
 * proposed design or an earlier commit.
 */
const CompareSwitcher = ({
  comparison,
  analyzedAt,
}: {
  comparison: Comparison | undefined;
  analyzedAt: string | undefined;
}) => {
  const { list, designs, base, busy, onChange } = comparison ?? {
    list: undefined,
    designs: [],
    base: undefined,
    busy: false,
    onChange: () => undefined,
  };
  const design = designs.find((each) => `${designPrefix}${each.file}` === base);
  const commit = list?.commits.find((each) => each.sha === base);
  const subtitle = busy
    ? "Comparing…"
    : design
      ? `vs design: ${design.title}`
      : commit
        ? `vs ${commit.short} ${commit.subject}`
        : analyzedAt
          ? `Analyzed ${new Date(analyzedAt).toLocaleTimeString()}`
          : "Not loaded";
  const header = (
    <>
      <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
        {base ? <GitCompare className="size-4" /> : <Network className="size-4" />}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5 leading-none">
        <span className="font-medium">System map</span>
        <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
      </div>
    </>
  );
  const offered = comparison && ((list?.commits.length ?? 0) > 0 || designs.length > 0);
  if (!offered) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <div className="flex h-12 items-center gap-2 p-2 text-sm">{header}</div>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
                title="Compare with a proposed design or an earlier commit"
              />
            }
          >
            {header}
            <ChevronsUpDown className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-(--anchor-width) min-w-80" align="start">
            <DropdownMenuRadioGroup
              value={base ?? none}
              onValueChange={(value: unknown) =>
                onChange(value === none || typeof value !== "string" ? undefined : value)
              }
            >
              <DropdownMenuGroup>
                <DropdownMenuLabel>Compare with</DropdownMenuLabel>
                <DropdownMenuRadioItem closeOnSelect value={none}>
                  Nothing: the code as it is
                </DropdownMenuRadioItem>
              </DropdownMenuGroup>
              {designs.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Proposed designs</DropdownMenuLabel>
                    {designs.map((each) => (
                      <DropdownMenuRadioItem
                        closeOnSelect
                        key={each.file}
                        value={`${designPrefix}${each.file}`}
                        title={each.summary ? `${each.file}\n${each.summary}` : each.file}
                      >
                        {short(each.title)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuGroup>
                </>
              )}
              {list && list.commits.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Commits</DropdownMenuLabel>
                    {list.commits.map((each) => {
                      const head = each.sha === list.head;
                      const label = head
                        ? list.dirty
                          ? "Uncommitted changes"
                          : short(each.subject)
                        : each.branchPoint
                          ? `${list.defaultBranch} (branch point): ${short(each.subject)}`
                          : short(each.subject);
                      return (
                        <DropdownMenuRadioItem
                          closeOnSelect
                          key={each.sha}
                          value={each.sha}
                          title={`${each.subject}\n${each.author}, ${new Date(each.date).toLocaleString()}`}
                        >
                          <span className="font-mono text-xs text-muted-foreground">
                            {head ? "HEAD" : each.short}
                          </span>
                          <span className="truncate">{label}</span>
                        </DropdownMenuRadioItem>
                      );
                    })}
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
};

const SearchForm = ({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) => (
  <form onSubmit={(event) => event.preventDefault()}>
    <SidebarGroup className="py-0">
      <SidebarGroupContent className="relative">
        <Label htmlFor="search" className="sr-only">
          Search
        </Label>
        <SidebarInput
          id="search"
          placeholder={placeholder}
          className="pl-8"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 opacity-50 select-none" />
      </SidebarGroupContent>
    </SidebarGroup>
  </form>
);

const matches = (query: string, ...texts: ReadonlyArray<string>) => {
  const wanted = query.trim().toLowerCase();
  return wanted === "" || texts.some((text) => text.toLowerCase().includes(wanted));
};

/** A small square in the diagram's color for a kind of box: yellow for a manager… */
const Swatch = ({ kind, className = "" }: { kind: BoxKind; className?: string }) => (
  <span aria-hidden="true" className={`swatch ${kind} ${className}`} />
);

/** A collapsible group of the sidebar, as in shadcn's sidebar-02 block. */
/** Which of the sidebar's groups are open, by id: all start closed. */
const OpenGroups = createContext<{
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
}>({ isOpen: () => false, setOpen: () => undefined });

const NavGroup = ({
  id,
  title,
  kind,
  change,
  muted = false,
  action,
  children,
}: {
  /** Its id among the sidebar's groups, for whether it is open. */
  id: string;
  title: string;
  /** Colors a swatch beside the title as the diagram colors its boxes. */
  kind?: BoxKind | undefined;
  /** What changed in it, shown even when it is closed. */
  change?: Change | undefined;
  muted?: boolean;
  action?: ComponentProps<typeof SidebarGroupAction>;
  children: ReactNode;
}) => {
  const groups = useContext(OpenGroups);
  return (
    <Collapsible
      open={groups.isOpen(id)}
      onOpenChange={(open) => groups.setOpen(id, open)}
      className="group/collapsible"
    >
      <SidebarGroup>
        <SidebarGroupLabel
          render={<CollapsibleTrigger />}
          className={`group/label text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${action ? "pr-8" : ""} ${muted ? "text-muted-foreground" : ""}`}
        >
          {kind && <Swatch kind={kind} className="mr-2" />}
          <span className="truncate">{title}</span>
          {change && (
            <span className="ml-1.5 flex">
              <ChangeBadge change={change} />
            </span>
          )}
          <ChevronRight className="ml-auto transition-transform group-data-open/collapsible:rotate-90" />
        </SidebarGroupLabel>
        {action && <SidebarGroupAction {...action} />}
        <CollapsibleContent>
          <SidebarGroupContent>{children}</SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
};

/** A service's operations, each one a use case to light up on the diagram. */
const operationItems = (
  service: Service,
  query: string,
  current: UseCase | undefined,
  diff: SystemDiff | undefined,
  onUseCase: (manager: string, operation: string) => void,
  sub: boolean,
) =>
  service.operations
    .filter((operation) => matches(query, operation.name, serviceTitle(service)))
    .map((operation) => {
      const active = current?.manager === service.id && current.operation === operation.name;
      const change = useCaseChange(service, operation.name, diff);
      const select = () => onUseCase(service.id, operation.name);
      return sub ? (
        <SidebarMenuSubItem key={operation.name}>
          <SidebarMenuSubButton
            render={<button type="button" className="w-full" />}
            isActive={active}
            title={operation.signature}
            onClick={select}
          >
            <span>{operation.name}</span>
            {change && <ChangeBadge change={change} />}
          </SidebarMenuSubButton>
        </SidebarMenuSubItem>
      ) : (
        <SidebarMenuItem key={operation.name}>
          <SidebarMenuButton isActive={active} title={operation.signature} onClick={select}>
            {operation.name}
          </SidebarMenuButton>
          {change && (
            <SidebarMenuBadge>
              <ChangeBadge change={change} />
            </SidebarMenuBadge>
          )}
        </SidebarMenuItem>
      );
    });

interface ClientCall {
  readonly service: string;
  readonly operation: string;
  /** `Members.add`. */
  readonly label: string;
}

/** The operations a client calls, once each, by label. */
const clientCalls = (map: SystemMap, client: Client): Array<ClientCall> => {
  const calls = new Map<string, ClientCall>();
  for (const step of client.calls) {
    if (step.type !== "call") continue;
    const service = map.services.find((each) => each.id === step.service);
    const label = `${service ? serviceTitle(service) : step.service}.${step.operation}`;
    calls.set(label, { service: step.service, operation: step.operation, label });
  }
  return [...calls.values()].sort((a, b) => a.label.localeCompare(b.label));
};

/**
 * What changed in a service: added or removed whole, or changed when anything in it did (an
 * operation, an implementation's code).
 */
const serviceChange = (service: Service, diff: SystemDiff | undefined): Change | undefined => {
  if (!diff) return undefined;
  const own = diff.changes[service.id];
  if (own) return own;
  return Object.keys(diff.changes).some(
    (key) => key.startsWith(`${service.id}#`) || key.startsWith(`${service.id}@`),
  )
    ? "changed"
    : undefined;
};

/** The layers the sidebar lists, in order, each with its heading. */
const layers = [
  ["client", "Clients"],
  ["manager", "Managers"],
  ["engine", "Engines"],
  ["resource-access", "Resource Access"],
  ["utility", "Utilities"],
  ["resource", "Schemas"],
] as const;

/**
 * The Services view's sidebar: managers, engines, accesses and utilities, each module (or service in
 * none) with its services and their operations, each a use case to trace on the diagram.
 */
const ServiceNav = ({
  map,
  modules,
  hidden,
  query,
  current,
  selected,
  diff,
  onToggleModule,
  onUseCase,
  onSelect,
  onShowTable,
}: {
  map: SystemMap;
  modules: ReadonlyArray<ManagerModule>;
  hidden: ReadonlySet<string>;
  query: string;
  current: UseCase | undefined;
  selected: string | undefined;
  diff: SystemDiff | undefined;
  onToggleModule: (module: string) => void;
  onUseCase: (manager: string, operation: string) => void;
  onSelect: (id: string) => void;
  /** Shows a table in the Schema view. */
  onShowTable: (id: string) => void;
}) => {
  const shown = modules.filter(
    (module) =>
      matches(query, module.title) ||
      module.services.some((service) =>
        service.operations.some((operation) =>
          matches(query, operation.name, serviceTitle(service)),
        ),
      ),
  );
  const clients = map.clients
    .map((client) => ({ client, calls: clientCalls(map, client) }))
    .filter(
      ({ client, calls }) =>
        matches(query, client.name) || calls.some((call) => matches(query, call.label)),
    )
    .sort((a, b) => a.client.name.localeCompare(b.client.name));
  if (shown.length === 0 && clients.length === 0 && schemasMatching(map, query).length === 0) {
    return <p className="px-4 py-2 text-sm text-muted-foreground">No use case matches.</p>;
  }
  return layers.map(([kind, heading]) => {
    const groups =
      kind === "client"
        ? clients.map(clientGroup)
        : kind === "resource"
          ? schemasMatching(map, query).map((schema) => (
              <SchemaGroup
                key={schema}
                map={map}
                schema={schema}
                query={query}
                selected={selected}
                diff={diff}
                hidden={hidden}
                tableEyes={false}
                onToggle={onToggleModule}
                onSelect={onSelect}
                onShowTable={onShowTable}
              />
            ))
          : shown.filter((module) => module.kind === kind).map(moduleGroup);
    if (groups.length === 0) return null;
    return (
      <div key={kind} className="pt-2">
        <div className="flex items-center gap-2 px-4 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <Swatch kind={kind} />
          {heading}
        </div>
        {groups}
      </div>
    );
  });

  /** A client: itself, then each operation it calls, a use case of the service that has it. */
  function clientGroup({ client, calls }: { client: Client; calls: ReadonlyArray<ClientCall> }) {
    const filter = matches(query, client.name) ? "" : query;
    return (
      <NavGroup
        key={client.id}
        id={client.id}
        title={capitalized(client.name)}
        kind="client"
        muted={hidden.has(client.id)}
        change={diff?.changes[client.id]}
        action={eye(hidden.has(client.id), () => onToggleModule(client.id))}
      >
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={selected === client.id}
              className="text-muted-foreground"
              onClick={() => onSelect(client.id)}
            >
              The client
            </SidebarMenuButton>
          </SidebarMenuItem>
          {calls
            .filter((call) => matches(filter, call.label))
            .map((call) => (
              <SidebarMenuItem key={call.label}>
                <SidebarMenuButton
                  isActive={
                    current?.manager === call.service && current.operation === call.operation
                  }
                  onClick={() => onUseCase(call.service, call.operation)}
                >
                  <span className="truncate">{call.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
        </SidebarMenu>
      </NavGroup>
    );
  }

  function moduleGroup(module: ManagerModule) {
    const isHidden = hidden.has(module.module);
    // A module's own title matching shows all of its use cases.
    const filter = matches(query, module.title) ? "" : query;
    return (
      <NavGroup
        key={module.module}
        id={module.module}
        title={module.title}
        change={moduleChange(module.services.map((service) => serviceChange(service, diff)))}
        kind={module.kind}
        muted={isHidden}
        action={eye(isHidden, () => onToggleModule(module.module))}
      >
        {isHidden ? (
          <p className="px-2 py-1 text-xs text-muted-foreground">Hidden from the diagram.</p>
        ) : (
          <SidebarMenu>
            {module.framed
              ? module.services
                  .filter((service) =>
                    service.operations.some((operation) =>
                      matches(filter, operation.name, serviceTitle(service)),
                    ),
                  )
                  .map((service) => (
                    <SidebarMenuItem key={service.id}>
                      <SidebarMenuButton
                        isActive={selected === service.id}
                        className="font-medium"
                        title={service.className}
                        onClick={() => onSelect(service.id)}
                      >
                        <span>{serviceTitle(service)}</span>
                        <ChangeBadge change={serviceChange(service, diff)} />
                      </SidebarMenuButton>
                      <SidebarMenuSub>
                        {operationItems(service, filter, current, diff, onUseCase, true)}
                      </SidebarMenuSub>
                    </SidebarMenuItem>
                  ))
              : module.services.flatMap((service) =>
                  operationItems(service, filter, current, diff, onUseCase, false),
                )}
          </SidebarMenu>
        )}
      </NavGroup>
    );
  }
};

/** The eye that hides a box, or shows it again. */
const eye = (isHidden: boolean, onClick: () => void) => ({
  title: isHidden ? "Show on the diagram" : "Hide from the diagram",
  onClick,
  children: isHidden ? <EyeOff /> : <Eye />,
});

/** The schemas, sorted, that match the search: by name or by a table's. */
const schemasMatching = (map: SystemMap, query: string) =>
  [...new Set(map.schema.tables.map((table) => schemaName(table)))]
    .sort()
    .filter(
      (schema) =>
        matches(query, schema) || tablesIn(map, schema).some((table) => matches(query, table.name)),
    );

/**
 * A schema and its tables. Clicking a table shows it in the Schema view; in the Schema view
 * itself, each table has an eye to hide it.
 */
const SchemaGroup = ({
  map,
  schema,
  query,
  selected,
  diff,
  hidden,
  tableEyes,
  onToggle,
  onSelect,
  onShowTable,
}: {
  map: SystemMap;
  schema: string;
  query: string;
  selected: string | undefined;
  diff: SystemDiff | undefined;
  hidden: ReadonlySet<string>;
  tableEyes: boolean;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onShowTable: (id: string) => void;
}) => {
  const id = schemaNodeId(schema);
  const isHidden = hidden.has(id);
  const filter = matches(query, schema) ? "" : query;
  return (
    <NavGroup
      id={id}
      title={schema}
      kind="resource"
      muted={isHidden}
      change={diff && moduleChange(tablesIn(map, schema).map((table) => diff.changes[table.id]))}
      action={eye(isHidden, () => onToggle(id))}
    >
      {isHidden ? (
        <p className="px-2 py-1 text-xs text-muted-foreground">Hidden from the diagram.</p>
      ) : (
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={selected === id}
              className="text-muted-foreground"
              onClick={() => onSelect(id)}
            >
              The schema
            </SidebarMenuButton>
          </SidebarMenuItem>
          {tablesIn(map, schema)
            .filter((table) => matches(filter, table.name))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((table) => {
              const tableHidden = tableEyes && hidden.has(table.id);
              return (
                <SidebarMenuItem key={table.id}>
                  <SidebarMenuButton
                    isActive={selected === table.id}
                    className={`font-mono text-xs ${tableHidden ? "text-muted-foreground" : ""}`}
                    onClick={() => onShowTable(table.id)}
                  >
                    <span>{table.name}</span>
                    <ChangeBadge change={diff?.changes[table.id]} />
                  </SidebarMenuButton>
                  {tableEyes && (
                    <SidebarMenuAction {...eye(tableHidden, () => onToggle(table.id))} />
                  )}
                </SidebarMenuItem>
              );
            })}
        </SidebarMenu>
      )}
    </NavGroup>
  );
};

/** The Schema view's sidebar: each schema and its tables, each one to show or hide. */
const SchemaNav = ({
  map,
  query,
  ...props
}: Omit<ComponentProps<typeof SchemaGroup>, "schema" | "tableEyes">) => {
  const shown = schemasMatching(map, query);
  if (shown.length === 0) {
    return <p className="px-4 py-2 text-sm text-muted-foreground">No table matches.</p>;
  }
  return shown.map((schema) => (
    <SchemaGroup key={schema} map={map} schema={schema} query={query} tableEyes {...props} />
  ));
};

/** The sidebar group a box or table is listed in: its module's, client's or schema's. */
const groupOf = (map: SystemMap | undefined, id: string | undefined): string | undefined => {
  if (!map || id === undefined) return undefined;
  const service = map.services.find((each) => each.id === id);
  if (service) return hideKey(service);
  const module = moduleOfNode(id);
  if (module !== undefined) return module;
  if (map.clients.some((each) => each.id === id)) return id;
  if (schemaOfNode(id) !== undefined) return id;
  const table = map.schema.tables.find((each) => each.id === id);
  return table ? schemaNodeId(schemaName(table)) : undefined;
};

export const AppSidebar = ({
  map,
  tab,
  onTab,
  modules,
  hiddenModules,
  onToggleModule,
  current,
  onUseCase,
  selected,
  onSelect,
  diff,
  onShowTable,
  comparison,
  ...props
}: Omit<ComponentProps<typeof Sidebar>, "onSelect"> & {
  /** The map drawn, with what a comparison removed. */
  map: SystemMap | undefined;
  tab: Tab;
  onTab: (tab: Tab) => void;
  modules: ReadonlyArray<ManagerModule>;
  hiddenModules: ReadonlySet<string>;
  onToggleModule: (module: string) => void;
  current: UseCase | undefined;
  onUseCase: (manager: string, operation: string) => void;
  selected: string | undefined;
  onSelect: (id: string) => void;
  diff: SystemDiff | undefined;
  /** Shows a table in the Schema view, its schema opened around it. */
  onShowTable: (id: string) => void;
  comparison: Comparison | undefined;
}) => {
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const searching = query.trim() !== "";
  const groups = useMemo(
    () => ({
      // Searching opens every group that matches.
      isOpen: (id: string) => searching || openGroups.has(id),
      setOpen: (id: string, open: boolean) =>
        setOpenGroups((now) => {
          const next = new Set(now);
          if (open) next.add(id);
          else next.delete(id);
          return next;
        }),
    }),
    [searching, openGroups],
  );
  // What is selected, or the use case, opens the group it is listed in.
  const holder = groupOf(map, selected ?? current?.manager);
  useEffect(() => {
    if (holder !== undefined)
      setOpenGroups((now) => (now.has(holder) ? now : new Set(now).add(holder)));
  }, [holder]);
  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <CompareSwitcher comparison={comparison} analyzedAt={map?.generatedAt} />
        <SidebarMenu className="flex-row gap-1">
          {(
            [
              ["services", "Services", Boxes],
              ["schema", "Schema", Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <SidebarMenuItem key={id} className="flex-1">
              <SidebarMenuButton isActive={tab === id} onClick={() => onTab(id)}>
                <Icon />
                <span>{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
        <SearchForm
          value={query}
          onChange={setQuery}
          placeholder={tab === "services" ? "Search services and operations…" : "Search tables…"}
        />
      </SidebarHeader>
      <SidebarContent className="sidebar-scroll gap-0">
        <OpenGroups.Provider value={groups}>
          {map &&
            (tab === "services" ? (
              <ServiceNav
                map={map}
                modules={modules}
                hidden={hiddenModules}
                query={query}
                current={current}
                selected={selected}
                diff={diff}
                onToggleModule={onToggleModule}
                onUseCase={onUseCase}
                onSelect={onSelect}
                onShowTable={onShowTable}
              />
            ) : (
              <SchemaNav
                map={map}
                query={query}
                selected={selected}
                diff={diff}
                hidden={hiddenModules}
                onToggle={onToggleModule}
                onSelect={onSelect}
                onShowTable={onShowTable}
              />
            ))}
        </OpenGroups.Provider>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
};
