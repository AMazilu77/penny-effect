// Tells TypeScript about the extra fields our NextAuth callbacks add
// (see `callbacks` in src/lib/auth.ts), so code can use `session.user.id`
// and `session.user.role` without casting to `any`.
import type { DefaultSession } from "next-auth";
import type { Role } from "@/lib/permissions";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: Role } & DefaultSession["user"];
  }
  // What `authorize` (Credentials) and the Prisma adapter (Google) hand to
  // the jwt callback at sign-in.
  interface User {
    role?: Role;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    /**
     * Refreshed from the database on every server-side session read
     * (src/lib/auth.ts). Only used to show or hide the Admin link: admin
     * pages and actions re-check the database themselves.
     */
    role?: Role;
  }
}
