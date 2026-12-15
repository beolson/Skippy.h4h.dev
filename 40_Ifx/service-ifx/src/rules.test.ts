/**
 * Proves the layer and naming rules. Each `@ts-expect-error` marks a forbidden case: if a rule ever
 * stops rejecting it, type checking (`just check`) fails on the unused directive.
 */
import { Context, Effect, Layer, Schema } from "effect";
import { Workflow, WorkflowEngine } from "effect/workflow";
import { describe, expect, test } from "vite-plus/test";
import { Client, Engine, Job, Manager, ResourceAccess, Utility } from "./index";

// A service that is not ours, such as a 3rd-party SDK client.
class ThirdParty extends Context.Service<ThirdParty, { readonly value: string }>()("ThirdParty") {}

class TextUtility extends Utility.Contract<
  TextUtility,
  { upper(s: string): Effect.Effect<string> }
>()("test/text-utility") {}
class StockAccess extends ResourceAccess.Contract<StockAccess, { read(): Effect.Effect<string> }>()(
  "test/stock-access",
) {}
class LedgerAccess extends ResourceAccess.Contract<
  LedgerAccess,
  { read(): Effect.Effect<string> }
>()("test/ledger-access") {}
class PricingEngine extends Engine.Contract<
  PricingEngine,
  { apply(s: string): Effect.Effect<string> }
>()("test/pricing-engine") {}
class RoundingEngine extends Engine.Contract<
  RoundingEngine,
  { apply(s: string): Effect.Effect<string> }
>()("test/rounding-engine") {}
class OrderManager extends Manager.Contract<OrderManager, { order(): Effect.Effect<string> }>()(
  "test/order-manager",
) {}
class InvoiceManager extends Manager.Contract<
  InvoiceManager,
  { invoice(): Effect.Effect<string> }
>()("test/invoice-manager") {}

const LaterJob = Job.make("test-later", { payload: { name: Schema.String } });

/** Depends on a service, as a layer's build effect would. */
const use = <I, S>(service: Context.Key<I, S>): Effect.Effect<void, never, I> =>
  Effect.asVoid(service);

const read = { read: () => Effect.succeed("") };
const apply = { apply: (s: string) => Effect.succeed(s) };
const upper = { upper: (s: string) => Effect.succeed(s) };
const order = { order: () => Effect.succeed("") };

describe("allowed edges compile", () => {
  test("every allowed edge", () => {
    Utility.layer(TextUtility, Effect.as(use(ThirdParty), upper));
    ResourceAccess.layer(StockAccess, Effect.as(use(TextUtility), read));
    Engine.layer(PricingEngine, Effect.as(use(TextUtility), apply));
    Manager.layer(
      OrderManager,
      Effect.as(
        Effect.all([use(StockAccess), use(PricingEngine), use(TextUtility), use(LaterJob.Client)]),
        order,
      ),
    );
    expect(true).toBe(true);
  });
});

describe("forbidden edges do not compile", () => {
  test("ResourceAccess → engine, ResourceAccess, manager or 3rd party", () => {
    // @ts-expect-error ResourceAccess may not depend on Engine
    ResourceAccess.layer(StockAccess, Effect.as(use(PricingEngine), read));
    // @ts-expect-error ResourceAccess may not depend on ResourceAccess
    ResourceAccess.layer(StockAccess, Effect.as(use(LedgerAccess), read));
    // @ts-expect-error ResourceAccess may not depend on Manager
    ResourceAccess.layer(StockAccess, Effect.as(use(OrderManager), read));
    // @ts-expect-error ResourceAccess may not depend on a service that is not ours
    ResourceAccess.layer(StockAccess, Effect.as(use(ThirdParty), read));
  });

  test("engine → engine, ResourceAccess or manager", () => {
    // @ts-expect-error Engine may not depend on Engine
    Engine.layer(PricingEngine, Effect.as(use(RoundingEngine), apply));
    // @ts-expect-error Engine may not depend on ResourceAccess
    Engine.layer(PricingEngine, Effect.as(use(StockAccess), apply));
    // @ts-expect-error Engine may not depend on Manager
    Engine.layer(PricingEngine, Effect.as(use(OrderManager), apply));
  });

  test("manager → manager, except through a job", () => {
    // @ts-expect-error Manager may not depend on Manager
    Manager.layer(OrderManager, Effect.as(use(InvoiceManager), order));
    // @ts-expect-error Manager may not depend on a service that is not ours
    Manager.layer(OrderManager, Effect.as(use(ThirdParty), order));
  });

  test("utility → our services", () => {
    // @ts-expect-error Utility may not depend on ResourceAccess
    Utility.layer(TextUtility, Effect.as(use(StockAccess), upper));
    // @ts-expect-error Utility may not depend on Utility
    Utility.layer(TextUtility, Effect.as(use(TextUtility), upper));
  });

  test("contracts may not leak requirements through their methods", () => {
    class LeakyAccess extends ResourceAccess.Contract<
      LeakyAccess,
      // @ts-expect-error contract methods must return Effect<A, E, never>
      { read(): Effect.Effect<string, never, TextUtility> }
    >()("test/leaky-access") {}
    expect(LeakyAccess.kind).toBe("resource-access");
  });

  test("a contract implemented as the wrong kind", () => {
    // @ts-expect-error StockAccess is a ResourceAccess contract
    expect(() => Engine.succeed(StockAccess, read)).toThrow();
  });

  test("workflow managers follow the manager rules", () => {
    const Flow = Workflow.make("test-flow", {
      payload: { name: Schema.String },
      idempotencyKey: ({ name }) => name,
    });
    Manager.workflow(OrderManager, {
      workflow: Flow,
      body: ({ name }) => Effect.tap(use(StockAccess), () => Effect.log(name)),
      make: () => order,
    });
    Manager.workflow(OrderManager, {
      workflow: Flow,
      // @ts-expect-error Manager may not depend on Manager
      body: ({ name }) => Effect.tap(use(InvoiceManager), () => Effect.log(name)),
      make: () => order,
    });
  });

  test("clients call only managers", async () => {
    const runtime = Client.runtime(
      Layer.mergeAll(
        Manager.succeed(OrderManager, { order: () => Effect.succeed("ordered") }),
        ResourceAccess.succeed(StockAccess, read),
        WorkflowEngine.layerMemory,
      ),
    );
    await expect(runtime.run(OrderManager.use((m) => m.order()))).resolves.toBe("ordered");
    // @ts-expect-error Client may not depend on ResourceAccess
    void runtime.run(use(StockAccess));
    await runtime.dispose();
  });

  test("job workers are clients", () => {
    Job.worker(LaterJob, ({ name }) => Effect.tap(use(OrderManager), () => Effect.log(name)));
    // @ts-expect-error Client may not depend on Engine
    Job.worker(LaterJob, ({ name }) => Effect.tap(use(PricingEngine), () => Effect.log(name)));
  });
});

describe("base classes share an implementation's code", () => {
  // The shared half: everything but the hook each subclass fills in.
  abstract class StockAccessBase
    extends ResourceAccess.Base(StockAccess)
    implements Context.Service.Shape<typeof StockAccess>
  {
    constructor(protected readonly text: TextUtility["Service"]) {
      super();
    }
    protected abstract source(): string;
    read() {
      return this.text.upper(this.source());
    }
  }
  class WarehouseStock extends StockAccessBase {
    protected source() {
      return "warehouse";
    }
  }
  const textLive = Utility.succeed(TextUtility, { upper: (s) => Effect.succeed(s.toUpperCase()) });

  test("a subclass becomes a layer, and its dependencies are checked there", async () => {
    const live = ResourceAccess.layer(
      StockAccess,
      Effect.map(TextUtility, (text) => new WarehouseStock(text)),
    );
    const value = await Effect.runPromise(
      StockAccess.use((stock) => stock.read()).pipe(Effect.provide(live), Effect.provide(textLive)),
    );
    expect(value).toBe("WAREHOUSE");
    expect(StockAccessBase.contract).toBe(StockAccess);
    ResourceAccess.layer(
      StockAccess,
      // @ts-expect-error ResourceAccess may not depend on Engine, even when the class takes it
      Effect.map(Effect.zip(TextUtility, PricingEngine), ([text]) => new WarehouseStock(text)),
    );
  });

  test("methods keep `this` when taken off the service", async () => {
    const live = ResourceAccess.layer(
      StockAccess,
      Effect.map(TextUtility, (text) => new WarehouseStock(text)),
    );
    const value = await Effect.runPromise(
      Effect.gen(function* () {
        // Base binds every method, so taking one off the service is safe.
        // oxlint-disable-next-line typescript/unbound-method
        const { read } = yield* StockAccess;
        return yield* read();
      }).pipe(Effect.provide(live), Effect.provide(textLive)),
    );
    expect(value).toBe("WAREHOUSE");
  });

  test("a base class is for its own kind of contract", () => {
    // @ts-expect-error StockAccess is a ResourceAccess contract
    expect(() => Engine.Base(StockAccess)).toThrow();
  });

  test("a subclass that leaves an operation out does not compile", () => {
    // @ts-expect-error read is missing
    abstract class Incomplete
      extends ResourceAccess.Base(StockAccess)
      implements Context.Service.Shape<typeof StockAccess> {}
    expect(Incomplete.contract).toBe(StockAccess);
  });
});

describe("names follow the naming rules", () => {
  test("valid names", () => {
    Manager.Contract<unknown, object>()("test/welcome-manager");
    Manager.Contract<unknown, object>()("test/account-manager/members"); // a service of a module
    ResourceAccess.Contract<unknown, object>()("test/calendar-access/events"); // so is an access's
    Engine.Contract<unknown, object>()("test/formatting-engine"); // engines may use a gerund
    ResourceAccess.Contract<unknown, object>()("test/message-access");
    Utility.Contract<unknown, object>()("id-utility");
    expect(true).toBe(true);
  });

  test("invalid names do not compile", () => {
    // @ts-expect-error must end with "-manager"
    Manager.Contract<unknown, object>()("test/welcome-service");
    // @ts-expect-error a ResourceAccess name ends with "-access", not "-accessor"
    ResourceAccess.Contract<unknown, object>()("test/message-accessor");
    // @ts-expect-error two-part compound: one word, then the suffix
    Manager.Contract<unknown, object>()("test/background-welcome-manager");
    // @ts-expect-error kebab case, not Pascal case
    Engine.Contract<unknown, object>()("test/FormattingEngine");
    // @ts-expect-error the prefix must be a word
    Engine.Contract<unknown, object>()("test/-engine");
    // @ts-expect-error only engines may use a gerund as the prefix
    Manager.Contract<unknown, object>()("test/greeting-manager");
    // @ts-expect-error only engines may use a gerund as the prefix
    ResourceAccess.Contract<unknown, object>()("test/billing-access");
    // @ts-expect-error a manager service follows its module: "account-manager/members"
    Manager.Contract<unknown, object>()("test/members");
    // @ts-expect-error the module must be a valid manager name
    Manager.Contract<unknown, object>()("test/account-service/members");
    // @ts-expect-error a module's service is one word
    Manager.Contract<unknown, object>()("test/account-manager/linked-accounts");
    // @ts-expect-error only engines may use a gerund in a name
    Manager.Contract<unknown, object>()("test/account-manager/billing");
    // @ts-expect-error only managers and ResourceAccess are modules of services
    Engine.Contract<unknown, object>()("test/pricing-engine/rules");
    // @ts-expect-error only managers and ResourceAccess are modules of services
    Utility.Contract<unknown, object>()("test/id-utility/random");
    // @ts-expect-error an access module's service follows a valid access name
    ResourceAccess.Contract<unknown, object>()("test/calendar-accessor/events");
  });
});
