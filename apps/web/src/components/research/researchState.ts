import { WS_METHODS } from "@von/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@von/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../../connection/runtime";

export const researchSearchConfig = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "research:search-config",
  tag: WS_METHODS.researchGetSearchConfig,
  staleTimeMs: 5_000,
  idleTtlMs: 60_000,
});

export const researchSetSearchConfig = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:set-search-config",
  tag: WS_METHODS.researchSetSearchConfig,
});

export const researchTestSearchProvider = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:test-search-provider",
  tag: WS_METHODS.researchTestSearchProvider,
});

export const researchBuildPlan = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:build-plan",
  tag: WS_METHODS.researchBuildPlan,
});

export const researchExecute = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:execute",
  tag: WS_METHODS.researchExecute,
});

export const researchGetRun = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "research:get-run",
  tag: WS_METHODS.researchGetRun,
  staleTimeMs: 2_000,
  idleTtlMs: 60_000,
});

export const researchListRuns = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "research:list-runs",
  tag: WS_METHODS.researchListRuns,
  staleTimeMs: 5_000,
  idleTtlMs: 60_000,
});

export const researchPauseRun = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:pause-run",
  tag: WS_METHODS.researchPauseRun,
});

export const researchFinishEarlyRun = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:finish-early-run",
  tag: WS_METHODS.researchFinishEarlyRun,
});

export const researchCancelRun = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:cancel-run",
  tag: WS_METHODS.researchCancelRun,
});

export const researchSaveReport = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "research:save-report",
  tag: WS_METHODS.researchSaveReport,
});
