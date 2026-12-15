import { Context, Duration, Effect, Layer, LayerMap } from "effect";
import type { AnyContract, Branded, ContractKind } from "./kind";

/**
 * The service a caller depends on to choose one of a contract's implementations at run time, such
 * as the Google or the Apple implementation of `CalendarAccess`, by a key it only knows per call.
 * It carries the contract's kind, so depending on it is checked like depending on the contract.
 */
export interface StrategyOf<Self, K extends ContractKind> extends Branded<K> {
  readonly key: `${string}/strategy`;
  readonly contract: Self;
}

export interface StrategyShape<Self> {
  /** The implementations to choose from. */
  readonly keys: ReadonlyArray<string>;
  /** A layer providing the implementation chosen by `key`. Dies on an unknown key, or if it fails to build. */
  select(key: string): Layer.Layer<Self>;
}

type StrategyTag<Self, K extends ContractKind> = Context.Service<
  StrategyOf<Self, K>,
  StrategyShape<Self>
> & { readonly kind: K };

const tags = new Map<string, unknown>();

/**
 * The strategy service of `contract`: `yield* Strategy.of(CalendarAccess)` in a layer's build
 * effect, then `CalendarAccess.use(…).pipe(Effect.provide(strategy.select(provider)))`.
 */
export const of = <K extends ContractKind, Self, Shape>(
  contract: AnyContract<K, Self, Shape>,
): StrategyTag<Self, K> => {
  const key = `${contract.key}/strategy`;
  const existing = tags.get(key);
  if (existing) return existing as StrategyTag<Self, K>;
  const tag = Object.assign(Context.Service<StrategyOf<Self, K>, StrategyShape<Self>>(key), {
    kind: contract.kind as K,
  });
  tags.set(key, tag);
  return tag;
};

/**
 * Several implementations of one contract, chosen at run time by key, built on Effect's
 * `LayerMap`. Provides its strategy service (`Strategy.of(contract)`), for callers that choose.
 * Given a `default`, it also provides the contract itself, as that implementation. Leave the
 * default out when every caller must choose: when what all implementations share is a service of
 * its own. Each implementation is built once, on first use, and kept for the app's life.
 *
 * ```ts
 * Strategy.layer(CalendarAccessProvider, { google: CalendarAccessProviderGoogle, apple: CalendarAccessProviderApple })
 * ```
 *
 * Only apps assemble it, as they choose every other implementation.
 */
export function layer<
  K extends ContractKind,
  Self,
  Shape,
  const Layers extends Record<string, Layer.Layer<Self, any, any>>,
>(
  contract: AnyContract<K, Self, Shape>,
  implementations: Layers,
  options: { readonly default: keyof Layers & string },
): Layer.Layer<
  Self | StrategyOf<Self, K>,
  Layer.Error<Layers[keyof Layers]>,
  Layer.Services<Layers[keyof Layers]>
>;
export function layer<
  K extends ContractKind,
  Self,
  Shape,
  const Layers extends Record<string, Layer.Layer<Self, any, any>>,
>(
  contract: AnyContract<K, Self, Shape>,
  implementations: Layers,
): Layer.Layer<
  StrategyOf<Self, K>,
  Layer.Error<Layers[keyof Layers]>,
  Layer.Services<Layers[keyof Layers]>
>;
export function layer<K extends ContractKind, Self, Shape>(
  contract: AnyContract<K, Self, Shape>,
  implementations: Record<string, Layer.Layer<Self, any, any>>,
  options?: { readonly default: string },
): Layer.Layer<any, any, any> {
  const tag = of(contract);
  const keys = Object.keys(implementations);
  const strategy = Layer.effect(
    tag,
    Effect.gen(function* () {
      const map = yield* LayerMap.make(
        (key: string) => {
          const implementation = implementations[key];
          return (
            implementation ??
            Layer.effectDiscard(
              Effect.die(new Error(`${contract.key}: no implementation named "${key}"`)),
            )
          );
        },
        { idleTimeToLive: Duration.infinity },
      );
      return tag.of({
        keys,
        // A failure to build an implementation is a defect: a misconfigured app, not a business case.
        select: (key) => Layer.orDie(map.get(key)) as Layer.Layer<Self>,
      });
    }),
  );
  if (options === undefined) return strategy;
  const fallback = Layer.unwrap(
    Effect.map(Effect.service(tag), (each) => each.select(options.default)),
  );
  return Layer.provideMerge(fallback, strategy);
}
