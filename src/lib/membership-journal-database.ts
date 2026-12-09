import { createDatabaseConnector } from "./mongodb";
import { createMembershipJournal } from "./membership-journal";
import type { MembershipJournalDocument } from "./membership-journal";

export const connectJournalDatabase = createDatabaseConnector("MONGODB_JOURNAL_URI", {
  waitQueueTimeoutMS: 5_000,
  socketTimeoutMS: 5_000,
  connectAttemptTimeoutMS: 5_000,
});

export async function openMembershipJournal() {
  const connection = await connectJournalDatabase();
  if (!connection.db) throw new Error("Membership journal database is unavailable");
  return createMembershipJournal(connection.db.collection<MembershipJournalDocument>("membershipjournal"));
}
