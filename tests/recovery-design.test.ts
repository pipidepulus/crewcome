import { describe, expect, it } from "vitest";

type Event = {
  operation: string;
  action: "registration" | "revocation";
  phase: "attempt" | "confirmed" | "uncertain";
};

// Durable coordination and atomic fencing are assumptions, not implemented services.
class IndependentState {
  gate: "open" | "closed" | "unavailable" = "open";
  usedGenerations = new Set(["before"]);
  journalFrozen = false;
  journalRecords: Event[] = [];
  submitted = new Map<number, Event>();
  nextWrite = 0;
  baselineVerified = true;
}

class RecoveryModel {
  constructor(readonly independent = new IndependentState()) {}

  get gate() { return this.independent.gate; }
  set gate(value: IndependentState["gate"]) { this.independent.gate = value; }
  get usedGenerations() { return this.independent.usedGenerations; }
  get journalFrozen() { return this.independent.journalFrozen; }
  set journalFrozen(value: boolean) { this.independent.journalFrozen = value; }
  get journalRecords() { return this.independent.journalRecords; }
  set journalRecords(value: Event[]) { this.independent.journalRecords = value; }
  get submitted() { return this.independent.submitted; }
  get baselineVerified() { return this.independent.baselineVerified; }
  set baselineVerified(value: boolean) { this.independent.baselineVerified = value; }
  databaseReachable = true;
  fence = { generation: "before", open: true, version: 0 };
  values: string[] = [];
  receipt: "allowed" | "revoked" = "allowed";
  membershipExists = false;
  reconciled = false;

  admit() {
    if (this.gate !== "open" || !this.databaseReachable || !this.fence.open) {
      throw new Error("Access denied");
    }
    return this.fence.generation;
  }

  stageWrite(generation: string) {
    return { generation, version: this.fence.version };
  }

  commitWrite(transaction: { generation: string; version: number }, value: string) {
    if (!this.databaseReachable || !this.fence.open ||
      transaction.generation !== this.fence.generation ||
      transaction.version !== this.fence.version) return false;
    this.fence.version++;
    this.values.push(value);
    return true;
  }

  closeFence() {
    this.fence = { ...this.fence, open: false, version: this.fence.version + 1 };
  }

  restoreOldBackup() {
    this.fence = { generation: "before", open: true, version: 0 };
    this.receipt = "allowed";
    this.values = [];
    this.reconciled = false;
  }

  installFreshFence(generation: string) {
    if (this.gate !== "closed" || this.databaseReachable) {
      throw new Error("Restored database must be isolated");
    }
    if (this.usedGenerations.has(generation)) throw new Error("Generation already used");
    this.usedGenerations.add(generation);
    this.fence = { generation, open: true, version: 0 };
    this.reconciled = false;
  }

  submitJournalWrite(event: Event) {
    if (this.journalFrozen) throw new Error("Journal frozen");
    const id = this.independent.nextWrite++;
    this.submitted.set(id, event);
    this.reconciled = false;
    return id;
  }

  completeJournalWrite(id: number, acknowledgement: "received" | "lost") {
    const event = this.submitted.get(id);
    if (!event) throw new Error("Unknown journal write");
    this.journalRecords.push(event);
    if (acknowledgement === "received") this.submitted.delete(id);
  }

  confirmSettledWrite(id: number) {
    if (!this.submitted.delete(id)) throw new Error("Unknown journal write");
  }

  freezeJournal() {
    this.journalFrozen = true;
    this.reconciled = false;
  }

  reconcile() {
    if (!this.journalFrozen || this.submitted.size || !this.baselineVerified) {
      throw new Error("Recovery requires review");
    }
    for (const event of this.journalRecords) {
      if (event.phase === "uncertain") throw new Error("Recovery requires review");
      if (event.phase === "attempt" && !this.journalRecords.some((result) =>
        result.operation === event.operation && result.action === event.action && result.phase === "confirmed",
      )) throw new Error("Recovery requires review");
      if (event.phase === "confirmed" && !this.journalRecords.some((attempt) =>
        attempt.operation === event.operation && attempt.action === event.action && attempt.phase === "attempt",
      )) throw new Error("Recovery requires review");
    }
    if (this.journalRecords.some((event) => event.action === "revocation" && event.phase === "attempt")) {
      this.receipt = "revoked";
    }
    this.reconciled = true;
  }

  reopen() {
    if (this.gate !== "closed" || !this.databaseReachable || !this.fence.open ||
      this.fence.generation === "before" || !this.journalFrozen ||
      this.submitted.size || !this.reconciled) throw new Error("Recovery requires review");
    this.gate = "open";
  }

  allowsMembership() {
    return this.gate === "open" && this.receipt === "allowed" && this.membershipExists;
  }
}

type Actor = "application" | "administrator" | "operator";

class RecoveryAuthorityModel {
  #gate: "open" | "closing" | "closed" = "open";
  get gate() { return this.#gate; }
  constructor() {
    Object.defineProperty(this, "gate", { configurable: false, get: () => this.#gate });
  }
  private readonly fences = new Set<"journal" | "application">();
  private readonly operations = new Map<number, { subject: string; action: "registration" | "revocation"; status: "uncertain" | "confirmed" }>();
  private readonly providerResponses = new Map<number, { operation: number; outcome: "success" | "failure" | "unknown" }[]>();
  private readonly conflicts = new Set<number>();
  private reviewed = false;
  private coordination = { outstanding: 0, accepting: true };
  membershipExists = false;

  private requireOperator(actor: Actor) {
    if (actor !== "operator") throw new Error("Operator required");
  }

  beginClosing(actor: Actor) {
    this.requireOperator(actor);
    if (this.#gate !== "open") throw new Error("Invalid transition");
    this.#gate = "closing";
    this.fences.clear();
    this.reviewed = false;
  }

  confirmFence(actor: Actor, fence: "journal" | "application") {
    this.requireOperator(actor);
    if (this.#gate !== "closing") throw new Error("Invalid transition");
    this.fences.add(fence);
  }

  close(actor: Actor) {
    this.requireOperator(actor);
    if (this.#gate !== "closing") throw new Error("Invalid transition");
    if (this.fences.size !== 2) throw new Error("Fences not confirmed");
    this.#gate = "closed";
  }

  review(actor: Actor) {
    this.requireOperator(actor);
    if (this.#gate !== "closed") throw new Error("Invalid transition");
    this.reviewed = true;
  }

  reopen(actor: Actor) {
    this.requireOperator(actor);
    if (this.#gate !== "closed" || !this.reviewed || this.pendingOperations() !== 0) {
      throw new Error("Recovery requires review");
    }
    this.#gate = "open";
  }

  start(actor: Actor, action: "registration" | "revocation", subject = "user-1") {
    if (actor !== "application") throw new Error("Application required");
    if (this.#gate !== "open") throw new Error("Access denied");
    if ([...this.operations.values()].some((record) =>
      record.subject === subject && record.status === "uncertain" &&
      (record.action === action || action === "registration"),
    )) throw new Error("Operation requires review");
    const operation = this.operations.size;
    this.operations.set(operation, { subject, action, status: "uncertain" });
    return operation;
  }

  status(operation: number) {
    const record = this.operations.get(operation);
    if (!record) throw new Error("Unknown operation");
    return record.status;
  }

  observeMembership(exists: boolean) {
    this.membershipExists = exists;
  }

  providerResponds(
    operation: number,
    response: { operation: number; outcome: "success" | "failure" | "unknown" },
  ) {
    this.status(operation);
    const responses = this.providerResponses.get(operation) ?? [];
    if (responses.some((previous) =>
      previous.operation !== response.operation || previous.outcome !== response.outcome,
    )) {
      const record = this.operations.get(operation);
      if (!record) throw new Error("Unknown operation");
      this.operations.set(operation, { ...record, status: "uncertain" });
      this.conflicts.add(operation);
      this.reviewed = false;
    }
    this.providerResponses.set(operation, [...responses, response]);
  }

  private confirm(operation: number) {
    if (this.conflicts.has(operation)) throw new Error("Conflicting responses require review");
    const response = this.providerResponses.get(operation)?.[0];
    if (!response) throw new Error("Correlated response required");
    if (response.operation !== operation || response.outcome !== "success") {
      throw new Error("Correlated success required");
    }
    const record = this.operations.get(operation);
    if (!record) throw new Error("Unknown operation");
    this.operations.set(operation, { ...record, status: "confirmed" });
    this.reviewed = false;
  }

  recordConfirmed(actor: Actor, operation: number) {
    if (actor !== "application") throw new Error("Application required");
    if (this.fences.has("journal")) throw new Error("Journal frozen");
    this.confirm(operation);
  }

  recordRecoveryEvidence(actor: Actor, operation: number) {
    this.requireOperator(actor);
    if (this.#gate !== "closed") throw new Error("Invalid transition");
    this.confirm(operation);
  }

  retry(actor: Actor, operation: number) {
    if (actor !== "application") throw new Error("Application required");
    this.status(operation);
    throw new Error("Operation requires review");
  }

  updateCoordination(actor: Actor, value: { outstanding: number; accepting: boolean }) {
    if (actor !== "application") throw new Error("Application required");
    this.coordination = value;
  }

  readCoordination() {
    return this.coordination;
  }

  pendingOperations() {
    return [...this.operations.values()].filter((operation) => operation.status === "uncertain").length;
  }
}

const revocation: Event = { operation: "revoke-1", action: "revocation", phase: "attempt" };
const registration: Event = { operation: "register-1", action: "registration", phase: "attempt" };

function installFence(model: RecoveryModel, generation: string) {
  model.gate = "closed";
  model.databaseReachable = false;
  model.installFreshFence(generation);
  model.databaseReachable = true;
}

describe("recovery protocol model (not production integration)", () => {
  it("denies admission when the independent gate is closed or unavailable", () => {
    const model = new RecoveryModel();
    model.gate = "closed";
    expect(() => model.admit()).toThrow("Access denied");
    model.gate = "unavailable";
    expect(() => model.admit()).toThrow("Access denied");
  });

  type CutoverState = {
    gate: "closed" | "open" | "unavailable";
    oldFence: boolean;
    journalFence: boolean;
    journalDrained: boolean;
    paths: Record<"public" | "private" | "existing", boolean>;
    appCredential: boolean;
    operatorAccess: boolean;
    restored: boolean;
    generation: string;
    usedGenerations: Set<string>;
    installedGeneration: string | null;
    fenceConfirmed: boolean;
    routed: boolean;
    reconciled: boolean;
    reviewed: boolean;
    uncertain: Set<string>;
  };

  class CutoverModel {
    constructor(readonly state: CutoverState = {
      gate: "closed", oldFence: true, journalFence: true, journalDrained: true,
      paths: { public: false, private: false, existing: false },
      appCredential: false, operatorAccess: true, restored: false, generation: "old",
      usedGenerations: new Set(["old"]), installedGeneration: null,
      fenceConfirmed: false, routed: false, reconciled: false, reviewed: false, uncertain: new Set(),
    }) {}

    private requireClosure() {
      if (this.state.gate !== "closed" || !this.state.oldFence ||
        !this.state.journalFence || !this.state.journalDrained) {
        throw new Error("Closure not verified");
      }
    }

    private requireIsolation() {
      if (Object.values(this.state.paths).some(Boolean) ||
        this.state.appCredential || !this.state.operatorAccess) {
        throw new Error("Isolation not verified");
      }
    }

    restore(snapshotGeneration = "old") {
      this.requireClosure();
      this.requireIsolation();
      this.state.restored = true;
      this.state.generation = snapshotGeneration;
      this.state.installedGeneration = null;
      this.state.fenceConfirmed = false;
      this.state.reconciled = false;
      this.state.reviewed = false;
      this.state.routed = false;
    }

    installFence(generation: string) {
      this.requireClosure();
      this.requireIsolation();
      if (!this.state.restored) throw new Error("Restore not completed");
      if (generation === this.state.generation || this.state.usedGenerations.has(generation)) {
        throw new Error("Generation already used");
      }
      this.state.usedGenerations.add(generation);
      this.state.generation = generation;
      this.state.installedGeneration = generation;
    }

    route() {
      this.requireClosure();
      if (!this.state.restored || this.state.installedGeneration === null ||
        this.state.generation !== this.state.installedGeneration ||
        !this.state.fenceConfirmed) throw new Error("Fence not confirmed");
      if (!this.state.reconciled) throw new Error("Recovery requires review");
      this.state.paths.public = true;
      this.state.appCredential = true;
      this.state.routed = true;
    }

    recordUncertainty(operation: string) {
      this.state.uncertain.add(operation);
      this.state.reconciled = false;
      this.state.reviewed = false;
    }

    resolveUncertainty(operation: string) {
      if (!this.state.uncertain.delete(operation)) throw new Error("Unknown uncertain operation");
      this.state.reconciled = false;
      this.state.reviewed = false;
    }

    reopen() {
      if (this.state.gate !== "closed" || !this.state.oldFence ||
        !this.state.journalFence || !this.state.journalDrained ||
        !this.state.restored || this.state.installedGeneration === null ||
        this.state.generation !== this.state.installedGeneration ||
        !this.state.fenceConfirmed || !this.state.routed ||
        !this.state.reconciled || !this.state.reviewed || this.state.uncertain.size > 0) {
        throw new Error("Recovery requires review");
      }
      this.state.gate = "open";
    }

    requestWrite(admittedGeneration: string) {
      const connected = this.state.paths.existing ||
        (this.state.appCredential && (this.state.paths.public || this.state.paths.private));
      return connected && this.state.generation === admittedGeneration;
    }
  }

  describe("isolated restore cutover model (not production integration)", () => {
    it.each(["oldFence", "journalFence", "journalDrained"] as const)(
      "does not restore when %s is unconfirmed", (missing) => {
        const model = new CutoverModel();
        model.state[missing] = false;
        expect(() => model.restore()).toThrow("Closure not verified");
        expect(model.state.restored).toBe(false);
      },
    );

    it.each(["public", "private", "existing"] as const)(
      "does not restore while the application has a %s route", (path) => {
        const model = new CutoverModel();
        model.state.paths[path] = true;
        expect(() => model.restore()).toThrow("Isolation not verified");
        expect(model.state.restored).toBe(false);
      },
    );

    it("does not restore with application credentials or without verified operator access", () => {
      const model = new CutoverModel();
      model.state.appCredential = true;
      expect(() => model.restore()).toThrow("Isolation not verified");
      model.state.appCredential = false;
      model.state.operatorAccess = false;
      expect(() => model.restore()).toThrow("Isolation not verified");
    });

    it("blocks an old request during restore and after the fresh fence and cutover", () => {
      const model = new CutoverModel();
      model.restore();
      expect(model.requestWrite("old")).toBe(false);
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.route();
      expect(model.state.paths.public).toBe(true);
      expect(model.requestWrite("old")).toBe(false);
    });

    it("exposes a late write if a connection reaches the restored old fence before replacement", () => {
      const model = new CutoverModel();
      model.restore();
      model.state.paths.existing = true;
      expect(model.requestWrite("old")).toBe(true);
      expect(() => model.installFence("recovery-1")).toThrow("Isolation not verified");
      expect(model.state.generation).toBe("old");
    });

    it("does not route traffic when the new fence acknowledgement is uncertain", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.reconciled = true;
      expect(() => model.route()).toThrow("Fence not confirmed");
      expect(model.state.routed).toBe(false);
    });

    it("invalidates earlier fence and review evidence when another restore starts", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.state.reviewed = true;
      model.restore();
      expect(model.state.generation).toBe("old");
      expect(model.state.fenceConfirmed).toBe(false);
      expect(model.state.reconciled).toBe(false);
      expect(model.state.reviewed).toBe(false);
      expect(() => model.route()).toThrow("Fence not confirmed");
      expect(model.state.routed).toBe(false);
    });

    it("uses a different generation for each recovery, including after restart", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      const firstGeneration = model.state.generation;
      const restarted = new CutoverModel(model.state);
      restarted.restore(firstGeneration);
      expect(() => restarted.installFence(firstGeneration)).toThrow("Generation already used");
      restarted.installFence("recovery-2");
      expect(restarted.state.generation).not.toBe(firstGeneration);
      restarted.state.fenceConfirmed = true;
      restarted.state.reconciled = true;
      restarted.route();
      expect(restarted.requestWrite(firstGeneration)).toBe(false);
      expect(restarted.requestWrite(restarted.state.generation)).toBe(true);
    });

    it("does not reopen after restart with an uncertain remote operation or unavailable gate", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.route();
      model.state.reviewed = true;
      model.recordUncertainty("operation-1");
      const restarted = new CutoverModel(model.state);
      expect(() => restarted.reopen()).toThrow("Recovery requires review");
      expect(restarted.state.gate).toBe("closed");
      restarted.resolveUncertainty("operation-1");
      restarted.state.gate = "unavailable";
      expect(() => restarted.reopen()).toThrow("Recovery requires review");
      expect(restarted.state.gate).toBe("unavailable");
    });

    it("requires a new reconciliation and review after uncertainty is resolved", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.route();
      model.state.reviewed = true;
      model.recordUncertainty("operation-1");
      expect(model.state.reconciled).toBe(false);
      expect(model.state.reviewed).toBe(false);
      expect(() => model.reopen()).toThrow("Recovery requires review");
      model.state.reconciled = true;
      model.state.reviewed = true;
      expect(() => model.reopen()).toThrow("Recovery requires review");
      model.resolveUncertainty("operation-1");
      expect(model.state.reconciled).toBe(false);
      expect(model.state.reviewed).toBe(false);
      expect(() => model.reopen()).toThrow("Recovery requires review");
      model.state.reconciled = true;
      expect(() => model.reopen()).toThrow("Recovery requires review");
      model.state.reviewed = true;
      model.reopen();
      expect(model.state.gate).toBe("open");
    });

    it("does not reopen while another uncertain operation remains", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.route();
      model.recordUncertainty("operation-1");
      model.recordUncertainty("operation-2");
      model.resolveUncertainty("operation-1");
      model.state.reconciled = true;
      model.state.reviewed = true;
      expect(() => model.reopen()).toThrow("Recovery requires review");
      expect(model.state.gate).toBe("closed");
    });

    it("reopens after the isolated restore, confirmed fence, reconciliation and review", () => {
      const model = new CutoverModel();
      model.restore();
      model.installFence("recovery-1");
      model.state.fenceConfirmed = true;
      model.state.reconciled = true;
      model.route();
      model.state.reviewed = true;
      model.reopen();
      expect(model.state.gate).toBe("open");
      expect(model.requestWrite("old")).toBe(false);
    });
  });

  describe("recovery authority model (not production integration)", () => {
    it("only lets the operator change the global gate", () => {
      const model = new RecoveryAuthorityModel();
      expect(() => model.beginClosing("application")).toThrow("Operator required");
      expect(() => model.beginClosing("administrator")).toThrow("Operator required");
      model.beginClosing("operator");
      expect(model.gate).toBe("closing");
      expect(() => model.beginClosing("operator")).toThrow("Invalid transition");
    });

    it("does not allow direct replacement of the operator-owned gate", () => {
      const model = new RecoveryAuthorityModel();
      model.beginClosing("operator");
      expect(Reflect.set(model, "gate", "open")).toBe(false);
      expect(() => model.start("application", "registration")).toThrow("Access denied");
    });

    it("does not admit work if an application shadows the public gate view", () => {
      const model = new RecoveryAuthorityModel();
      model.beginClosing("operator");
      expect(() => Object.defineProperty(model, "gate", { value: "open" })).toThrow(TypeError);
      expect(model.gate).toBe("closing");
      expect(() => model.start("application", "registration")).toThrow("Access denied");
    });

    it("requires both confirmed fences before closure and reconciliation before reopening", () => {
      const model = new RecoveryAuthorityModel();
      model.beginClosing("operator");
      expect(() => model.close("operator")).toThrow("Fences not confirmed");
      model.confirmFence("operator", "journal");
      expect(() => model.close("operator")).toThrow("Fences not confirmed");
      model.confirmFence("operator", "application");
      model.close("operator");
      expect(() => model.reopen("application")).toThrow("Operator required");
      expect(() => model.reopen("operator")).toThrow("Recovery requires review");
      model.review("operator");
      model.reopen("operator");
      expect(model.gate).toBe("open");
    });

    it("keeps a creation uncertain despite absence, operator review, and a late effect", () => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "registration");
      model.beginClosing("operator");
      model.confirmFence("operator", "journal");
      model.confirmFence("operator", "application");
      model.close("operator");
      model.observeMembership(false);
      model.review("operator");
      expect(() => model.reopen("operator")).toThrow("Recovery requires review");
      model.observeMembership(true);
      expect(model.gate).toBe("closed");
      expect(model.status(operation)).toBe("uncertain");
      expect(() => model.reopen("operator")).toThrow("Recovery requires review");
    });

    it("blocks reattempting an uncertain removal even after observing a membership", () => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "revocation");
      model.observeMembership(true);
      expect(model.status(operation)).toBe("uncertain");
      expect(() => model.retry("application", operation)).toThrow("Operation requires review");
    });

    it("blocks another start for the same unresolved user and action", () => {
      const model = new RecoveryAuthorityModel();
      model.start("application", "revocation", "user-1");
      expect(() => model.start("application", "revocation", "user-1")).toThrow("Operation requires review");
      expect(() => model.start("application", "registration", "user-1")).toThrow("Operation requires review");
      expect(() => model.start("application", "revocation", "user-2")).not.toThrow();
    });

    it("only records a confirmed outcome after a correlated provider response", () => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "registration");
      expect(() => model.recordConfirmed("application", operation)).toThrow("Correlated response required");
      model.providerResponds(operation, { operation, outcome: "success" });
      expect(() => model.recordConfirmed("operator", operation)).toThrow("Application required");
      model.recordConfirmed("application", operation);
      expect(model.status(operation)).toBe("confirmed");
      model.beginClosing("operator");
      model.confirmFence("operator", "journal");
      model.confirmFence("operator", "application");
      model.close("operator");
      model.review("operator");
      model.reopen("operator");
      expect(model.gate).toBe("open");
    });

    it("requires another review if correlated evidence arrives after review", () => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "registration");
      model.beginClosing("operator");
      model.confirmFence("operator", "journal");
      model.confirmFence("operator", "application");
      model.close("operator");
      model.review("operator");
      model.providerResponds(operation, { operation, outcome: "success" });
      expect(() => model.recordConfirmed("application", operation)).toThrow("Journal frozen");
      expect(() => model.recordRecoveryEvidence("application", operation)).toThrow("Operator required");
      model.recordRecoveryEvidence("operator", operation);
      expect(() => model.reopen("operator")).toThrow("Recovery requires review");
      model.review("operator");
      model.reopen("operator");
      expect(model.gate).toBe("open");
    });

    it.each([
      ["different operation", { operation: 999, outcome: "success" }],
      ["failed response", { operation: 0, outcome: "failure" }],
      ["ambiguous response", { operation: 0, outcome: "unknown" }],
    ] as const)("does not confirm a %s", (_description, response) => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "registration");
      model.providerResponds(operation, response);
      expect(() => model.recordConfirmed("application", operation)).toThrow("Correlated success required");
      expect(model.status(operation)).toBe("uncertain");
    });

    it("invalidates confirmation and review when later provider evidence conflicts", () => {
      const model = new RecoveryAuthorityModel();
      const operation = model.start("application", "registration");
      model.providerResponds(operation, { operation, outcome: "success" });
      model.recordConfirmed("application", operation);
      model.beginClosing("operator");
      model.confirmFence("operator", "journal");
      model.confirmFence("operator", "application");
      model.close("operator");
      model.review("operator");
      model.providerResponds(operation, { operation, outcome: "failure" });
      expect(model.status(operation)).toBe("uncertain");
      expect(() => model.reopen("operator")).toThrow("Recovery requires review");
      expect(() => model.recordRecoveryEvidence("operator", operation)).toThrow("Conflicting responses require review");
    });

    it("shows that a coordination update privilege cannot change the separate operator gate", () => {
      const model = new RecoveryAuthorityModel();
      model.start("application", "registration");
      model.beginClosing("operator");
      model.updateCoordination("application", { outstanding: 0, accepting: true });
      expect(model.readCoordination()).toEqual({ outstanding: 0, accepting: true });
      expect(model.gate).toBe("closing");
      expect(model.pendingOperations()).toBe(1);
      expect(() => model.start("application", "registration")).toThrow("Access denied");
      expect(() => model.close("application")).toThrow("Operator required");
    });
  });

  it.each(["commit-first", "fence-first"] as const)(
    "orders a staged write and the closing fence: %s", (order) => {
      const model = new RecoveryModel();
      const transaction = model.stageWrite(model.admit());
      model.gate = "closed";
      if (order === "commit-first") {
        expect(model.commitWrite(transaction, "write")).toBe(true);
        model.closeFence();
        expect(model.values).toEqual(["write"]);
      } else {
        model.closeFence();
        expect(model.commitWrite(transaction, "write")).toBe(false);
        expect(model.values).toEqual([]);
      }
    },
  );

  it("exposes the unsafe window if an old backup is reachable before its fence is replaced", () => {
    const model = new RecoveryModel();
    const generation = model.admit();
    model.gate = "closed";
    model.closeFence();
    model.restoreOldBackup();
    expect(model.commitWrite(model.stageWrite(generation), "late write")).toBe(true);
  });

  it("blocks an old request when the restored database stays isolated until a fresh fence is installed", () => {
    const model = new RecoveryModel();
    const generation = model.admit();
    model.gate = "closed";
    model.closeFence();
    model.databaseReachable = false;
    model.restoreOldBackup();
    expect(model.commitWrite(model.stageWrite(generation), "late write")).toBe(false);
    model.installFreshFence("recovery-1");
    model.databaseReachable = true;
    model.freezeJournal();
    model.reconcile();
    model.reopen();
    expect(model.commitWrite(model.stageWrite(generation), "late write")).toBe(false);
    expect(model.values).toEqual([]);
  });

  it("requires a fresh generation for each recovery", () => {
    const model = new RecoveryModel();
    installFence(model, "recovery-1");
    model.freezeJournal();
    model.reconcile();
    model.reopen();
    const generation = model.admit();
    model.gate = "closed";
    model.databaseReachable = false;
    model.restoreOldBackup();
    expect(() => model.installFreshFence("recovery-1")).toThrow("Generation already used");
    model.installFreshFence("recovery-2");
    model.databaseReachable = true;
    model.reconcile();
    model.reopen();
    expect(model.commitWrite(model.stageWrite(generation), "late write")).toBe(false);
  });

  it("requires the gate and database isolation to install a fence", () => {
    const model = new RecoveryModel();
    expect(() => model.installFreshFence("recovery-1")).toThrow("Restored database must be isolated");
    model.gate = "closed";
    expect(() => model.installFreshFence("recovery-1")).toThrow("Restored database must be isolated");
    model.databaseReachable = false;
    model.gate = "unavailable";
    expect(() => model.installFreshFence("recovery-1")).toThrow("Restored database must be isolated");
  });

  it("drains submitted journal writes and does not treat lost acknowledgement as settled", () => {
    const model = new RecoveryModel();
    const id = model.submitJournalWrite(registration);
    model.freezeJournal();
    expect(() => model.submitJournalWrite(revocation)).toThrow("Journal frozen");
    expect(() => model.reconcile()).toThrow("Recovery requires review");
    model.completeJournalWrite(id, "lost");
    expect(model.journalRecords).toEqual([registration]);
    expect(() => model.reconcile()).toThrow("Recovery requires review");
    model.confirmSettledWrite(id);
    expect(() => model.reconcile()).toThrow("Recovery requires review");
  });

  it("does not reopen without a frozen, reconciled journal and verified baseline", () => {
    const model = new RecoveryModel();
    installFence(model, "recovery-1");
    expect(() => model.reopen()).toThrow("Recovery requires review");
    model.freezeJournal();
    model.baselineVerified = false;
    expect(() => model.reconcile()).toThrow("Recovery requires review");
    model.baselineVerified = true;
    model.journalRecords.push(registration);
    expect(() => model.reconcile()).toThrow("Recovery requires review");
    expect(() => model.reopen()).toThrow("Recovery requires review");
  });

  it("finds an unresolved durable attempt after the recovery process restarts", () => {
    const previous = new RecoveryModel();
    const write = previous.submitJournalWrite(registration);
    previous.completeJournalWrite(write, "received");
    const restarted = new RecoveryModel();
    restarted.journalRecords = [...previous.journalRecords];
    installFence(restarted, "recovery-1");
    restarted.freezeJournal();
    expect(() => restarted.reconcile()).toThrow("Recovery requires review");
    expect(() => restarted.reopen()).toThrow("Recovery requires review");
  });

  it("restores an old receipt and reconstructs a confirmed revocation from the independent journal", () => {
    const model = new RecoveryModel();
    model.receipt = "revoked";
    model.journalRecords.push(revocation, { ...revocation, phase: "confirmed" });
    model.gate = "closed";
    model.databaseReachable = false;
    model.restoreOldBackup();
    expect(model.receipt).toBe("allowed");
    model.installFreshFence("recovery-1");
    model.databaseReachable = true;
    model.freezeJournal();
    model.reconcile();
    model.reopen();
    model.membershipExists = true;
    expect(model.receipt).toBe("revoked");
    expect(model.allowsMembership()).toBe(false);
  });

  it("keeps an uncertain creation closed even after a late membership appears", () => {
    const model = new RecoveryModel();
    model.journalRecords.push(registration, { ...registration, phase: "uncertain" });
    installFence(model, "recovery-1");
    model.freezeJournal();
    model.membershipExists = true;
    expect(() => model.reconcile()).toThrow("Recovery requires review");
    expect(() => model.reopen()).toThrow("Recovery requires review");
    expect(model.allowsMembership()).toBe(false);
  });

  it("does not reuse a generation after the recovery process restarts", () => {
    const previous = new RecoveryModel();
    installFence(previous, "recovery-1");
    previous.freezeJournal();
    previous.reconcile();
    previous.reopen();
    const generation = previous.admit();
    const restarted = new RecoveryModel(previous.independent);
    restarted.gate = "closed";
    restarted.databaseReachable = false;
    expect(() => restarted.installFreshFence("recovery-1")).toThrow("Generation already used");
    restarted.installFreshFence("recovery-2");
    restarted.databaseReachable = true;
    restarted.reconcile();
    restarted.reopen();
    expect(restarted.commitWrite(restarted.stageWrite(generation), "late write")).toBe(false);
  });

  it("does not reopen after restart while an earlier journal write remains in flight", () => {
    const previous = new RecoveryModel();
    const id = previous.submitJournalWrite(registration);
    previous.freezeJournal();
    const restarted = new RecoveryModel(previous.independent);
    installFence(restarted, "recovery-1");
    expect(() => restarted.reconcile()).toThrow("Recovery requires review");
    previous.completeJournalWrite(id, "lost");
    expect(() => restarted.reopen()).toThrow("Recovery requires review");
    expect(() => restarted.reconcile()).toThrow("Recovery requires review");
    restarted.confirmSettledWrite(id);
    expect(() => restarted.reconcile()).toThrow("Recovery requires review");
  });
});
