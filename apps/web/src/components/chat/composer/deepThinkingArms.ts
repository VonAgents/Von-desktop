import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../../rpc/atomRegistry";

/** Per-thread Deep Thinking mode toggle for Chat notebooks (sticky until toggled off). */
const deepThinkingThreadsAtom = Atom.make<Readonly<Record<string, boolean>>>({}).pipe(
  Atom.keepAlive,
);

export function readDeepThinkingEnabled(threadKey: string): boolean {
  return appAtomRegistry.get(deepThinkingThreadsAtom)[threadKey] === true;
}

export function setDeepThinkingEnabled(threadKey: string, enabled: boolean): void {
  const current = appAtomRegistry.get(deepThinkingThreadsAtom);
  if (enabled) {
    if (current[threadKey] === true) return;
    appAtomRegistry.set(deepThinkingThreadsAtom, { ...current, [threadKey]: true });
    return;
  }
  if (current[threadKey] === undefined) return;
  const { [threadKey]: _removed, ...rest } = current;
  appAtomRegistry.set(deepThinkingThreadsAtom, rest);
}

export function toggleDeepThinkingEnabled(threadKey: string): boolean {
  const next = !readDeepThinkingEnabled(threadKey);
  setDeepThinkingEnabled(threadKey, next);
  return next;
}

export function useDeepThinkingEnabled(threadKey: string): boolean {
  return useAtomValue(deepThinkingThreadsAtom)[threadKey] === true;
}
