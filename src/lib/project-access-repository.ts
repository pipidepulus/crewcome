import { z } from "zod";
import { connectDatabase } from "./mongodb";
import type { ProjectAccessRepository } from "./project-auth";

const id = z.string().min(1);
const companySchema = z.object({ _id: id, clerkOrgId: id });
const projectSchema = z.object({
  _id: id,
  companyId: id,
  supervisorId: id,
  assignedWorkerIds: z.array(id),
});
const profileSchema = z.object({ _id: id, companyId: id, clerkUserId: id });

async function database() {
  const connection = await connectDatabase();
  if (!connection.db) {
    throw new Error("MongoDB database is unavailable");
  }
  return connection.db;
}

export const projectAccessRepository: ProjectAccessRepository = {
  async findCompany(clerkOrgId) {
    const db = await database();
    const records = await db.collection<{ _id: string; clerkOrgId: string }>("companies")
      .find({ clerkOrgId }, { projection: { _id: 1, clerkOrgId: 1 } })
      .limit(2).toArray();
    if (records.length > 1) throw new Error("Company identity is ambiguous");
    if (!records.length) return null;
    const { _id, ...company } = companySchema.parse(records[0]);
    return { id: _id, ...company };
  },
  async findProject(projectId) {
    const db = await database();
    const record = await db.collection<{ _id: string }>("projects")
      .findOne({ _id: projectId }, {
        projection: { _id: 1, companyId: 1, supervisorId: 1, assignedWorkerIds: 1 },
      });
    if (!record) return null;
    const { _id, ...project } = projectSchema.parse(record);
    return { id: _id, ...project };
  },
  async findProfile(clerkUserId, companyId) {
    const db = await database();
    const records = await db.collection<{ _id: string; companyId: string; clerkUserId: string }>("userprofiles")
      .find({ clerkUserId, companyId }, { projection: { _id: 1, companyId: 1, clerkUserId: 1 } })
      .limit(2).toArray();
    if (records.length > 1) throw new Error("User profile identity is ambiguous");
    if (!records.length) return null;
    const { _id, ...profile } = profileSchema.parse(records[0]);
    return { id: _id, ...profile };
  },
};
