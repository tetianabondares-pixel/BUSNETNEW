import type { BlogDraft, SaveDraftResult } from "./blog-types";

type SaveDraft = (draft: BlogDraft, expectedVersion: number) => Promise<SaveDraftResult>;

export type DraftSaveState = {
  draft: BlogDraft;
  status: "saved" | "dirty" | "saving" | "conflict" | "error";
  lastSavedAt: string;
  conflict: BlogDraft | null;
  error: string | null;
};

export class DraftAutosave {
  private draft: BlogDraft;
  private revision = 0;
  private savedRevision = 0;
  private status: DraftSaveState["status"] = "saved";
  private lastSavedAt: string;
  private conflict: BlogDraft | null = null;
  private error: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<boolean> | null = null;
  private readonly save: SaveDraft;
  private readonly onChange: (state: DraftSaveState) => void;
  private readonly debounceMs: number;

  constructor(
    initialDraft: BlogDraft,
    save: SaveDraft,
    onChange: (state: DraftSaveState) => void,
    debounceMs = 1000,
  ) {
    this.draft = structuredClone(initialDraft);
    this.lastSavedAt = initialDraft.updatedAt;
    this.save = save;
    this.onChange = onChange;
    this.debounceMs = debounceMs;
  }

  snapshot(): DraftSaveState {
    return {
      draft: structuredClone(this.draft),
      status: this.status,
      lastSavedAt: this.lastSavedAt,
      conflict: this.conflict ? structuredClone(this.conflict) : null,
      error: this.error,
    };
  }

  update(draft: BlogDraft): void {
    if (draft.locale !== this.draft.locale) throw new Error("Cannot change the draft language");
    this.draft = { ...structuredClone(draft), version: this.draft.version };
    this.revision += 1;
    if (this.status !== "conflict" && this.status !== "error") {
      this.status = this.inFlight ? "saving" : "dirty";
      this.schedule();
    }
    this.notify();
  }

  async flush(): Promise<boolean> {
    this.clearTimer();
    while (this.revision !== this.savedRevision || this.inFlight) {
      if (this.status === "conflict" || this.status === "error") return false;
      if (this.inFlight) {
        if (!await this.inFlight) return false;
      } else if (!await this.saveOnce()) {
        return false;
      }
    }
    return true;
  }

  async retry(): Promise<boolean> {
    if (this.status === "conflict") return false;
    this.error = null;
    this.status = this.revision === this.savedRevision ? "saved" : "dirty";
    this.notify();
    return this.flush();
  }

  resolveConflict(choice: "keep-local" | "use-server"): void {
    if (!this.conflict || this.status !== "conflict") throw new Error("No conflict to resolve");
    const current = this.conflict;
    this.lastSavedAt = current.updatedAt;
    if (choice === "use-server") {
      this.draft = structuredClone(current);
      this.savedRevision = this.revision;
      this.status = "saved";
    } else {
      this.draft = { ...this.draft, translationId: current.translationId, version: current.version };
      this.status = "dirty";
      this.schedule();
    }
    this.conflict = null;
    this.error = null;
    this.notify();
  }

  close(): boolean {
    if (this.inFlight || this.revision !== this.savedRevision) return false;
    this.clearTimer();
    return true;
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private notify(): void {
    this.onChange(this.snapshot());
  }

  private async saveOnce(): Promise<boolean> {
    const revision = this.revision;
    const draft = structuredClone(this.draft);
    this.status = "saving";
    this.notify();
    const operation = (async (): Promise<boolean> => {
      try {
        const result = await this.save(draft, draft.version);
        if (result.kind === "conflict") {
          this.conflict = structuredClone(result.current);
          this.status = "conflict";
          return false;
        }
        this.savedRevision = revision;
        this.lastSavedAt = result.draft.updatedAt;
        this.draft = this.revision === revision
          ? structuredClone(result.draft)
          : { ...this.draft, version: result.draft.version };
        this.status = this.revision === this.savedRevision ? "saved" : "dirty";
        this.error = null;
        return true;
      } catch (error) {
        this.status = "error";
        this.error = error instanceof Error ? error.message : "Unable to save draft";
        return false;
      }
    })();
    this.inFlight = operation;
    const success = await operation;
    this.inFlight = null;
    this.notify();
    return success;
  }
}
