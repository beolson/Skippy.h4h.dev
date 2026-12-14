import type {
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
import { type ComponentProps, type ReactNode, useState } from "react";
import { designPrefix, useCaseChange } from "./changes";
import { type ManagerModule, schemaName, schemaNodeId, serviceTitle, tablesIn } from "./graph";
import type { DatabaseView } from "./database";
import { ChangeBadge } from "./nodes";
import { Checkbox } from "@/components/ui/checkbox";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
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

/** A collapsible group of the sidebar, as in shadcn's sidebar-02 block. */
const NavGroup = ({
  title,
  muted = false,
  action,
  children,
}: {
  title: string;
  muted?: boolean;
  action?: ComponentProps<typeof SidebarGroupAction>;
  children: ReactNode;
}) => (
  <Collapsible defaultOpen className="group/collapsible">
    <SidebarGroup>
      <SidebarGroupLabel
        render={<CollapsibleTrigger />}
        className={`group/label text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground ${action ? "pr-8" : ""} ${muted ? "text-muted-foreground line-through" : ""}`}
      >
        <span className="truncate">{title}</span>
        <ChevronRight className="ml-auto transition-transform group-data-open/collapsible:rotate-90" />
      </SidebarGroupLabel>
      {action && <SidebarGroupAction {...action} />}
      <CollapsibleContent>
        <SidebarGroupContent>{children}</SidebarGroupContent>
      </CollapsibleContent>
    </SidebarGroup>
  </Collapsible>
);

/** A manager's operations, each one a use case to light up on the diagram. */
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

/** The Services view's sidebar: each manager module, its services and their use cases. */
const ServiceNav = ({
  modules,
  hidden,
  query,
  current,
  selected,
  diff,
  onToggleModule,
  onUseCase,
  onSelect,
}: {
  modules: ReadonlyArray<ManagerModule>;
  hidden: ReadonlySet<string>;
  query: string;
  current: UseCase | undefined;
  selected: string | undefined;
  diff: SystemDiff | undefined;
  onToggleModule: (module: string) => void;
  onUseCase: (manager: string, operation: string) => void;
  onSelect: (id: string) => void;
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
  if (shown.length === 0) {
    return <p className="px-4 py-2 text-sm text-muted-foreground">No use case matches.</p>;
  }
  return shown.map((module) => {
    const isHidden = hidden.has(module.module);
    // A module's own title matching shows all of its use cases.
    const filter = matches(query, module.title) ? "" : query;
    return (
      <NavGroup
        key={module.module}
        title={module.title}
        muted={isHidden}
        action={{
          title: isHidden ? "Show on the diagram" : "Hide from the diagram",
          onClick: () => onToggleModule(module.module),
          children: isHidden ? <EyeOff /> : <Eye />,
        }}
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
                        {serviceTitle(service)}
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
  });
};

/** The Schema view's sidebar: each schema and its tables. */
const SchemaNav = ({
  map,
  query,
  selected,
  diff,
  onSelect,
}: {
  map: SystemMap;
  query: string;
  selected: string | undefined;
  diff: SystemDiff | undefined;
  onSelect: (id: string) => void;
}) => {
  const schemas = [...new Set(map.schema.tables.map((table) => schemaName(table)))].sort();
  const shown = schemas.filter(
    (schema) =>
      matches(query, schema) || tablesIn(map, schema).some((table) => matches(query, table.name)),
  );
  if (shown.length === 0) {
    return <p className="px-4 py-2 text-sm text-muted-foreground">No table matches.</p>;
  }
  return shown.map((schema) => {
    const filter = matches(query, schema) ? "" : query;
    return (
      <NavGroup key={schema} title={schema}>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={selected === schemaNodeId(schema)}
              className="text-muted-foreground"
              onClick={() => onSelect(schemaNodeId(schema))}
            >
              The schema
            </SidebarMenuButton>
          </SidebarMenuItem>
          {tablesIn(map, schema)
            .filter((table) => matches(filter, table.name))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((table) => (
              <SidebarMenuItem key={table.id}>
                <SidebarMenuButton
                  isActive={selected === table.id}
                  className="font-mono text-xs"
                  onClick={() => onSelect(table.id)}
                >
                  {table.name}
                </SidebarMenuButton>
                {diff?.changes[table.id] && (
                  <SidebarMenuBadge>
                    <ChangeBadge change={diff.changes[table.id]} />
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            ))}
        </SidebarMenu>
      </NavGroup>
    );
  });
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
  showUtilities,
  onShowUtilities,
  databaseView,
  onDatabaseView,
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
  showUtilities: boolean;
  onShowUtilities: (show: boolean) => void;
  databaseView: DatabaseView;
  onDatabaseView: (view: DatabaseView) => void;
  comparison: Comparison | undefined;
}) => {
  const [query, setQuery] = useState("");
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
          placeholder={tab === "services" ? "Search use cases…" : "Search tables…"}
        />
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {map &&
          (tab === "services" ? (
            <ServiceNav
              modules={modules}
              hidden={hiddenModules}
              query={query}
              current={current}
              selected={selected}
              diff={diff}
              onToggleModule={onToggleModule}
              onUseCase={onUseCase}
              onSelect={onSelect}
            />
          ) : (
            <SchemaNav
              map={map}
              query={query}
              selected={selected}
              diff={diff}
              onSelect={onSelect}
            />
          ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        {tab === "services" ? (
          <Label className="flex items-center gap-2 px-2 py-1 text-sm font-normal">
            <Checkbox
              checked={showUtilities}
              onCheckedChange={(checked) => onShowUtilities(checked === true)}
            />
            Show utilities
          </Label>
        ) : (
          <RadioGroup
            value={databaseView}
            onValueChange={(value) => onDatabaseView(value === "schemas" ? "schemas" : "tables")}
            className="gap-1 px-2 py-1"
          >
            {(
              [
                ["tables", "Whole database"],
                ["schemas", "Schemas only"],
              ] as const
            ).map(([value, label]) => (
              <Label key={value} className="flex items-center gap-2 py-1 text-sm font-normal">
                <RadioGroupItem value={value} />
                {label}
              </Label>
            ))}
          </RadioGroup>
        )}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
};
