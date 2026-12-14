import type { GeneratorVersion, MapPlan, PlanIssueCode, Severity } from "../../src/contracts/plan";
/** The small hand-written plans every layer is tested on (the resolve and text goldens pin them). */
export declare const VALID_PLAN_FIXTURES: readonly ["example-a", "example-b", "single-room", "two-rooms-door", "l-corridor-route", "cave", "multi-level-stairs", "outdoor-scatter"];
export type ValidPlanFixture = (typeof VALID_PLAN_FIXTURES)[number];
/** Every plan in test/fixtures/plans/. */
export declare const STORED_PLANS: readonly ["example-a", "example-b", "single-room", "two-rooms-door", "l-corridor-route", "cave", "multi-level-stairs", "outdoor-scatter", "chimney-lineup-v1", "enclosure-gates-v1", "heartroot-rift-v7", "inn-interior-v1", "interiors-lineup-v1", "keep-dungeon-v8", "market-street-v3", "night-market-v1", "old-stones-glade-v6", "purpose-lineup-v1", "smugglers-grotto-v3", "stall-lineup-v1", "three-step-glen-v1", "wall-recipes-v1", "ground-and-walls-v1", "condition-street-v1", "building-rooms-street-v1", "varied-street-v1", "two-quarters-v1", "railed-terrace-v1", "dungeon-complex-v1", "cell-rows-town-v1", "stated-character-v1", "gable-ends-street-v1", "ragged-tiers-town-v1", "tern-cove-landing-v1", "gull-wharf-natural-v1", "reed-ferry-crossing-v1", "round-ends-mooring-v1", "assembly-ground"];
/** Every plan in test/unit/gen/fixtures/. */
export declare const GENERATOR_TEST_PLANS: readonly ["dressed-cave", "dressed-cave-v2", "dressed-forest", "dressed-forest-v4", "hillside-v5", "sea-grotto", "terraced-hill"];
export type StoredPlan = (typeof STORED_PLANS)[number] | (typeof GENERATOR_TEST_PLANS)[number];
/** The directory a stored plan lives in. */
export declare function storedPlanUrl(name: StoredPlan): URL;
/** The `.json` files of each stored-plan directory (fixtures.test.ts compares them with the lists). */
export declare function storedPlanFiles(): {
    plans: string[];
    generatorTests: string[];
};
/** A fresh (deep) copy of a stored plan; `generator` re-points it at another generator. */
export declare function loadPlan(name: StoredPlan, opts?: {
    generator?: GeneratorVersion;
}): MapPlan;
export interface InvalidFixture {
    name: string;
    description: string;
    base: string;
    context?: {
        themes?: string[];
    };
    expect: Array<{
        code: PlanIssueCode;
        severity?: Severity;
        path: string;
        hintIncludes: string;
    }>;
    /** Raw JSON (not necessarily a MapPlan). */
    plan: unknown;
}
export declare function loadInvalidFixtures(): InvalidFixture[];
//# sourceMappingURL=index.d.ts.map