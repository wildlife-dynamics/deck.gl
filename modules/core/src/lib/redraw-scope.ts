// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

/** Accumulates all invalidation owners without losing mixed or unknown causes. */
export default class RedrawScope {
  private owners = new Set<string | null>();

  add(viewId: string | null): void {
    this.owners.add(viewId);
  }

  get hasPending(): boolean {
    return this.owners.size > 0;
  }

  get owner(): string | null {
    return this.owners.size === 1 ? this.owners.values().next().value || null : null;
  }

  clear(): void {
    this.owners.clear();
  }
}
