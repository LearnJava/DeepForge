import "dotenv/config";
import path from "node:path";
import { z } from "zod";

const schema = z.object({
  DEEPSEEK_API_KEY: z.string().default(""),
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
  DEEPSEEK_MODEL: z.string().default(""),
  DEEPSEEK_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  DEEPSEEK_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),
  DEEPFORGE_WORKSPACE: z.string().default("."),
  DEEPFORGE_MAX_TURNS: z.coerce.number().int().positive().default(20),
  DEEPFORGE_MAX_TOOL_OUTPUT_CHARS: z.coerce.number().int().positive().default(20_000),
  DEEPFORGE_APPROVE_WRITES: z.string().default("true"),
  DEEPFORGE_APPROVE_COMMANDS: z.string().default("true")
});

export interface AppConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  workspace: string;
  maxTurns: number;
  maxToolOutputChars: number;
  approveWrites: boolean;
  approveCommands: boolean;
}

export function loadConfig(cwd = process.cwd()): AppConfig {
  const env = schema.parse(process.env);
  return {
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: env.DEEPSEEK_BASE_URL.replace(/\/+$/, ""),
    model: env.DEEPSEEK_MODEL,
    timeoutMs: env.DEEPSEEK_TIMEOUT_MS,
    maxOutputTokens: env.DEEPSEEK_MAX_OUTPUT_TOKENS,
    workspace: path.resolve(cwd, env.DEEPFORGE_WORKSPACE),
    maxTurns: env.DEEPFORGE_MAX_TURNS,
    maxToolOutputChars: env.DEEPFORGE_MAX_TOOL_OUTPUT_CHARS,
    approveWrites: env.DEEPFORGE_APPROVE_WRITES.toLowerCase() !== "false",
    approveCommands: env.DEEPFORGE_APPROVE_COMMANDS.toLowerCase() !== "false"
  };
}
