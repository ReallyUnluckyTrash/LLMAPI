// src/llm/schema.js
import { z } from "zod";

export const changelogSchema = z.object({
  type: z.enum(["feat", "fix", "chore"]),
  scope: z.string(),
  changelog: z.string()
});