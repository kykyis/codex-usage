import type {
  ExecutionAgentsArgs,
  ExecutionDetailArgs,
  ExecutionEventsArgs,
  ExecutionRequest,
  ExecutionView
} from "./execution-contract.js";

type Assert<T extends true> = T;
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

export type ExecutionContractAssertions = [
  Assert<Equal<ExecutionView, "grouped" | "timeline" | "turn">>,
  Assert<Equal<ExecutionDetailArgs["generation"], string>>,
  Assert<Equal<ExecutionDetailArgs["eventId"], string>>,
  Assert<Equal<ExecutionEventsArgs["before"], number | undefined>>,
  Assert<Equal<ExecutionAgentsArgs[string], never>>,
  Assert<Equal<Extract<ExecutionRequest, { kind: "detail" }>["args"], ExecutionDetailArgs>>,
  Assert<Equal<{} extends ExecutionDetailArgs ? true : false, false>>,
  Assert<Equal<{} extends ExecutionEventsArgs ? true : false, true>>
];
