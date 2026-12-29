/**
 * A recording stand-in for the Supabase query builder, for tests only.
 *
 * Server actions and data functions are mostly query construction, and the bugs
 * that matter are in which filters a query carries: an update without
 * `user_id`, a read that forgets `deleted_at`, a write whose zero changed rows
 * goes unnoticed. Mocking `from()` to return canned data proves none of that.
 * This fake records every call in the chain, so a test can assert on the query
 * itself, and lets the test decide what each query returns.
 *
 * It models only what the app uses. Add a method here when the code under test
 * reaches for one, rather than reaching for `any` in the test.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type FakeAction = "select" | "insert" | "update" | "delete" | "rpc";

/** A filter or modifier in the order it was chained, e.g. `["eq", "id", "x"]`. */
export type FakeStep = [method: string, ...args: unknown[]];

export interface FakeCall {
  /** Table name, or the function name for `rpc`. */
  table: string;
  action: FakeAction;
  /** The row(s) written, the rpc arguments, or undefined for a read. */
  payload?: unknown;
  /** Columns from `.select()`, including the returning list after a write. */
  columns?: string;
  /** Options from `.select(columns, options)`, such as `{ count: "exact" }`. */
  selectOptions?: unknown;
  steps: FakeStep[];
  terminal?: "single" | "maybeSingle";
}

export interface FakeResult {
  data?: unknown;
  error?: { message: string; code?: string } | null;
  count?: number | null;
}

export type FakeResponder = (call: FakeCall) => FakeResult | undefined;

const FILTERS = ["eq", "neq", "is", "not", "in", "match", "lte", "lt", "gte", "gt", "order", "limit", "range"] as const;

interface FakeQuery extends PromiseLike<Required<FakeResult>> {
  select(columns?: string, options?: unknown): FakeQuery;
  insert(rows: unknown): FakeQuery;
  update(values: unknown): FakeQuery;
  delete(): FakeQuery;
  single(): PromiseLike<Required<FakeResult>>;
  maybeSingle(): PromiseLike<Required<FakeResult>>;
  [filter: string]: unknown;
}

export interface FakeSupabase {
  client: SupabaseClient;
  calls: FakeCall[];
  /** Calls against one table (or rpc name), optionally of one action. */
  callsTo(table: string, action?: FakeAction): FakeCall[];
}

/** True when the call chained `method(...args)` with exactly those arguments. */
export function hasStep(call: FakeCall, method: string, ...args: unknown[]): boolean {
  return call.steps.some(
    ([name, ...given]) =>
      name === method &&
      given.length === args.length &&
      given.every((value, index) => JSON.stringify(value) === JSON.stringify(args[index])),
  );
}

export function fakeSupabase(respond: FakeResponder = () => undefined): FakeSupabase {
  const calls: FakeCall[] = [];

  function settle(call: FakeCall): Promise<Required<FakeResult>> {
    const result = respond(call) ?? {};
    return Promise.resolve({
      data: result.data ?? null,
      error: result.error ?? null,
      count: result.count ?? null,
    });
  }

  function query(call: FakeCall): FakeQuery {
    calls.push(call);
    const builder: FakeQuery = {
      select(columns, options) {
        // `from().select()` is a read; `.insert().select()` names the returning columns.
        if (call.action === "select") call.selectOptions = options;
        call.columns = columns;
        return builder;
      },
      insert(rows) {
        call.action = "insert";
        call.payload = rows;
        return builder;
      },
      update(values) {
        call.action = "update";
        call.payload = values;
        return builder;
      },
      delete() {
        call.action = "delete";
        return builder;
      },
      single() {
        call.terminal = "single";
        return settle(call);
      },
      maybeSingle() {
        call.terminal = "maybeSingle";
        return settle(call);
      },
      then(onFulfilled, onRejected) {
        return settle(call).then(onFulfilled, onRejected);
      },
    };
    for (const name of FILTERS) {
      builder[name] = (...args: unknown[]) => {
        call.steps.push([name, ...args]);
        return builder;
      };
    }
    return builder;
  }

  const client = {
    from: (table: string) => query({ table, action: "select", steps: [] }),
    rpc: (name: string, args?: unknown) => query({ table: name, action: "rpc", payload: args, steps: [] }),
  } as unknown as SupabaseClient;

  return {
    client,
    calls,
    callsTo: (table, action) =>
      calls.filter((call) => call.table === table && (action === undefined || call.action === action)),
  };
}
