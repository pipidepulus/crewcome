import { z } from "zod";

const journalFields = z.object({
  operationId: z.string().min(1),
  userId: z.string().min(1),
  organizationId: z.string().min(1).optional(),
  actorId: z.string().min(1),
  action: z.enum(["registration", "revocation"]),
  phase: z.enum(["attempt", "succeeded", "review_required"]),
  membershipId: z.string().min(1).optional(),
  occurredAt: z.date(),
}).strict();

const hasMembershipForRegistration = (value: { action: string; phase: string; membershipId?: string }) =>
  value.action !== "registration" || value.phase !== "succeeded" || Boolean(value.membershipId);
const eventSchema = journalFields.extend({ id: z.string().min(1) })
  .refine(hasMembershipForRegistration, "A successful registration requires a membership identifier");
const documentSchema = journalFields.extend({ _id: z.string().min(1) })
  .refine(hasMembershipForRegistration, "A successful registration requires a membership identifier");

type MembershipJournalEvent = z.infer<typeof eventSchema>;
export type MembershipJournalDocument = z.infer<typeof documentSchema>;

interface JournalCollection {
  insertOne(
    document: MembershipJournalDocument,
    options: { writeConcern: { w: "majority"; wtimeoutMS: number } },
  ): Promise<{ acknowledged: boolean }>;
  findOne(
    filter: { _id: string },
    options: { readConcern: { level: "linearizable" }; readPreference: "primary"; maxTimeMS: number },
  ): Promise<MembershipJournalDocument | null>;
  find(
    filter: { userId?: string; _id?: { $gt: string } },
    options: { readConcern: { level: "majority" }; readPreference: "primary"; maxTimeMS: number },
  ): {
    sort(sort: { _id: 1 }): {
      limit(limit: number): { toArray(): Promise<MembershipJournalDocument[]> };
    };
  };
}

function parseDocument(value: MembershipJournalDocument): MembershipJournalEvent {
  const { _id, ...fields } = documentSchema.parse(value);
  return { id: _id, ...fields };
}

export function createMembershipJournal(collection: JournalCollection) {
  async function listPage(userId?: string, afterId?: string): Promise<MembershipJournalEvent[]> {
    const cursor = afterId === undefined ? undefined : z.string().min(1).parse(afterId);
    const records = await collection.find(
      { ...(userId === undefined ? {} : { userId }), ...(cursor === undefined ? {} : { _id: { $gt: cursor } }) },
      { readConcern: { level: "majority" }, readPreference: "primary", maxTimeMS: 5000 },
    ).sort({ _id: 1 }).limit(100).toArray();
    return records.map((record) => {
      const event = parseDocument(record);
      if (userId !== undefined && event.userId !== userId) {
        throw new Error("Membership journal event does not match the user");
      }
      return event;
    });
  }

  return {
    async append(event: MembershipJournalEvent): Promise<void> {
      const { id, ...fields } = eventSchema.parse(event);
      const result = await collection.insertOne(
        { _id: id, ...fields },
        { writeConcern: { w: "majority", wtimeoutMS: 5000 } },
      );
      if (!result.acknowledged) throw new Error("Membership journal write was not acknowledged");
    },
    async get(id: string): Promise<MembershipJournalEvent | null> {
      const eventId = z.string().min(1).parse(id);
      const value = await collection.findOne(
        { _id: eventId },
        { readConcern: { level: "linearizable" }, readPreference: "primary", maxTimeMS: 5000 },
      );
      if (!value) return null;
      const event = parseDocument(value);
      if (event.id !== eventId) throw new Error("Membership journal event does not match the identifier");
      return event;
    },
    async listForUser(userId: string, afterId?: string): Promise<MembershipJournalEvent[]> {
      const subject = z.string().min(1).parse(userId);
      return listPage(subject, afterId);
    },
    async listAll(afterId?: string): Promise<MembershipJournalEvent[]> {
      return listPage(undefined, afterId);
    },
  };
}
