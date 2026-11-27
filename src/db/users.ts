import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db } from "./index.ts";
import { users } from "./schema.ts";

export async function getOrCreateFirebaseUser(params: {
  uid: string;
  email: string;
  fullName?: string;
  role?: string;
  department?: string;
}) {
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedRole =
    String(params.role || "").trim().toLowerCase() === "admin"
      ? "admin"
      : "candidate";
  const displayName = (params.fullName || normalizedEmail.split("@")[0] || "HROS User").trim();

  try {
    const byEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (byEmail.length > 0) {
      const existing = byEmail[0];
      if (!existing.uid) {
        const updated = await db
          .update(users)
          .set({ uid: params.uid })
          .where(eq(users.id, existing.id))
          .returning();
        return updated[0] ?? existing;
      }
      return existing;
    }

    const result = await db
      .insert(users)
      .values({
        id: crypto.randomUUID(),
        uid: params.uid,
        email: normalizedEmail,
        passwordHash: "",
        fullName: displayName,
        phone: "",
        role: normalizedRole,
        jobTitle: normalizedRole === "admin" ? "Hospital Admin" : null,
        department:
          normalizedRole === "admin"
            ? params.department?.trim() || "Hospital Administration"
            : null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          fullName: displayName,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error("Database user upsert failed:", error);
    throw new Error("Database query failed. Please try again later.", {
      cause: error,
    });
  }
}
