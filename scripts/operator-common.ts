import { stderr, stdout } from "node:process";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../src/server/db/schema.ts";

const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function requireLocalDatabaseUrl(): string {
  const value = process.env.DATABASE_URL;
  if (!value) {
    throw new Error("DATABASE_URL must be configured in the ignored .env file");
  }
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must use PostgreSQL");
  }
  if (!localHosts.has(url.hostname)) {
    throw new Error(
      `Local operator commands refuse non-local database host ${url.hostname}`,
    );
  }
  return value;
}

export function createLocalDatabase() {
  const client = postgres(requireLocalDatabaseUrl(), {
    max: 1,
    prepare: false,
  });
  return { client, db: drizzle(client, { schema }) };
}

export function parseArguments(
  argv: string[],
  specifications: Record<
    string,
    { required?: boolean; repeatable?: boolean; flag?: boolean }
  >,
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) {
      throw new Error(`Unexpected argument: ${argument}`);
    }
    const name = argument.slice(2);
    const specification = specifications[name];
    if (!specification) {
      throw new Error(`Unknown option: --${name}`);
    }
    if (specification.flag) {
      if (result[name]) {
        throw new Error(`Option --${name} was supplied more than once`);
      }
      result[name] = ["true"];
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Option --${name} requires a value`);
    }
    index += 1;
    if (specification.repeatable) {
      result[name] = [...(result[name] ?? []), value];
    } else if (result[name]) {
      throw new Error(`Option --${name} was supplied more than once`);
    } else {
      result[name] = [value];
    }
  }
  for (const [name, specification] of Object.entries(specifications)) {
    if (specification.required && !result[name]) {
      throw new Error(`Option --${name} is required`);
    }
  }
  return result;
}

export function required(
  values: Record<string, string[]>,
  name: string,
): string {
  const [value] = values[name] ?? [];
  if (!value) throw new Error(`Option --${name} is required`);
  return value;
}

export function optional(
  values: Record<string, string[]>,
  name: string,
): string | undefined {
  return values[name]?.[0];
}

export function repeated(
  values: Record<string, string[]>,
  name: string,
): string[] {
  return values[name] ?? [];
}

export function runOperatorCommand(
  name: string,
  operation: () => Promise<void>,
): void {
  operation()
    .then(() => {
      stdout.write(`${name} completed.\n`);
    })
    .catch((error: unknown) => {
      stderr.write(
        `${name} failed: ${error instanceof Error ? error.message : "unknown error"}\n`,
      );
      process.exitCode = 1;
    });
}
