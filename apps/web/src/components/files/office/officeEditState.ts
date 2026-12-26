import { WS_METHODS } from "@von/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@von/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../../../connection/runtime";

export const officeSaveBytes = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "office:save-bytes",
  tag: WS_METHODS.officeSaveBytes,
});

export const officeFileHash = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "office:file-hash",
  tag: WS_METHODS.officeFileHash,
  staleTimeMs: 2_000,
  idleTtlMs: 30_000,
});

export const officeListRevisions = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "office:list-revisions",
  tag: WS_METHODS.officeListRevisions,
  staleTimeMs: 2_000,
  idleTtlMs: 30_000,
});

export const officeRestoreRevision = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "office:restore-revision",
  tag: WS_METHODS.officeRestoreRevision,
});

export const officeListRedlines = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "office:list-redlines",
  tag: WS_METHODS.officeListRedlines,
  staleTimeMs: 2_000,
  idleTtlMs: 30_000,
});

export const officeApplyRedlineAction = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "office:apply-redline-action",
  tag: WS_METHODS.officeApplyRedlineAction,
});

export const officeEditSelection = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "office:edit-selection",
  tag: WS_METHODS.officeEditSelection,
});

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
