import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Catalog } from "./catalog.ts";
import type { Db } from "./db.ts";
import { ALLERGENS, AppError, CITIES, DIETS, type User } from "./types.ts";

export const profileSchema = z.object({
  name: z.string().max(80),
  address: z.string().max(200),
  city: z.enum(CITIES),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)),
  budget: z.number().int().min(50).max(100000),
});
export const credentialsSchema = z.object({ email: z.email().max(200), password: z.string().min(8).max(72) });

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const COLUMNS = "id, email, name, address, city, lat, lng, diet, allergens, budget";

export function authService(db: Db, catalog: Catalog) {
  async function issueToken(userId: number) {
    const token = `tg_${randomBytes(24).toString("base64url")}`;
    await db.q("insert into tokens values ($1, $2, now() + interval '60 days')", [hash(token), userId]);
    return token;
  }
  async function create(email: string, password: string, p: Partial<z.infer<typeof profileSchema>>) {
    const city = p.city ?? "Bengaluru";
    const { lat, lng } = catalog.cityCentre(city);
    const [user] = await db.q<User>(
      `insert into users (email, password_hash, name, address, city, lat, lng, diet, allergens, budget)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) on conflict (email) do nothing returning ${COLUMNS}`,
      [email.toLowerCase(), await bcrypt.hash(password, 10), p.name ?? "", p.address ?? "", city, lat, lng,
        p.diet ?? "nonveg", JSON.stringify(p.allergens ?? []), p.budget ?? 500]);
    if (!user) throw new AppError("email_taken", "An account with this email already exists", 409);
    return { user, token: await issueToken(user.id) };
  }
  return {
    issueToken,
    signup: (email: string, password: string, p: Partial<z.infer<typeof profileSchema>> = {}) => create(email, password, p),
    async login(email: string, password: string) {
      const [row] = await db.q(`select ${COLUMNS}, password_hash from users where email = $1`, [email.toLowerCase()]);
      if (!row || !(await bcrypt.compare(password, row.password_hash))) {
        throw new AppError("bad_credentials", "Wrong email or password", 401);
      }
      const { password_hash: _, ...user } = row;
      return { user: user as User, token: await issueToken(user.id) };
    },
    /** A fresh, isolated user for the automated graders. */
    evalUser: (p: Partial<z.infer<typeof profileSchema>>) =>
      create(`eval-${randomUUID()}@eval.invalid`, randomUUID(), { address: "Test address", name: "Eval user", ...p }),
    async userForToken(token: string | undefined): Promise<User | null> {
      if (!token) return null;
      const [user] = await db.q<User>(
        `select ${COLUMNS.split(", ").map((c) => "u." + c).join(", ")} from tokens t join users u on u.id = t.user_id
         where t.token_hash = $1 and t.expires_at > now()`, [hash(token)]);
      return user ?? null;
    },
    async updateProfile(user: User, patch: Partial<z.infer<typeof profileSchema>>) {
      const next = { ...user, ...patch };
      const { lat, lng } = catalog.cityCentre(next.city);
      const [row] = await db.q<User>(
        `update users set name=$2, address=$3, city=$4, lat=$5, lng=$6, diet=$7, allergens=$8::jsonb, budget=$9
         where id=$1 returning ${COLUMNS}`,
        [user.id, next.name, next.address, next.city, lat, lng, next.diet, JSON.stringify(next.allergens), next.budget]);
      return row;
    },
  };
}
export type Auth = ReturnType<typeof authService>;
