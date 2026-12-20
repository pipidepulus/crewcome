import { z } from "zod";
import { Types } from "mongoose";
import { connectDatabase } from "./mongodb";
import type { ProjectAccessRepository } from "./project-auth";

const id = z.string().min(1);
const companyObjectId = z.string().regex(/^[a-f\d]{24}$/i);
const companySchema = z.object({ _id: id });
const projectSchema = z.object({
  _id: id,
  companyId: id,
  supervisorId: id,
  assignedWorkerIds: z.array(id),
  status: z.enum(["planning", "active", "completed", "archived"]),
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
  async findCompany(companyId) {
    const db = await database();
    const objectId = new Types.ObjectId(companyObjectId.parse(companyId));
    const records = await db.collection<{ _id: Types.ObjectId }>("companies")
      .find({ _id: objectId }, { projection: { _id: 1 } })
      .limit(2).toArray();
    if (records.length > 1) throw new Error("Company identity is ambiguous");
    if (!records.length) return null;
    const { _id } = companySchema.parse({
      _id: records[0]._id.toString(),
    });
    return { id: _id };
  },
  async findProject(projectId) {
    const db = await database();
    const record = await db.collection<{ _id: string }>("projects")
      .findOne({ _id: projectId }, {
        projection: {
          _id: 1,
          companyId: 1,
          supervisorId: 1,
          assignedWorkerIds: 1,
          status: 1,
        },
      });
    if (!record) return null;
      const { _id, ...project } = projectSchema.parse(record);
    return { id: _id, ...project };
  },
  async findProfile(clerkUserId, companyId) {
    const db = await database();
    const records = await db.collection<{ _id: Types.ObjectId; companyId: string; clerkUserId: string }>("userprofiles")
      .find({ clerkUserId, companyId }, { projection: { _id: 1, companyId: 1, clerkUserId: 1 } })
      .limit(2).toArray();
    if (records.length > 1) throw new Error("User profile identity is ambiguous");
    if (!records.length) return null;
    const { _id, ...profile } = profileSchema.parse({
      _id: records[0]._id.toString(),
      companyId: records[0].companyId,
      clerkUserId: records[0].clerkUserId,
    });
    return { id: _id, ...profile };
  },
};
