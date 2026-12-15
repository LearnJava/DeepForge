/**
 * Minimal JSON Schema validator covering the subset DeepForge tool
 * definitions actually use: type, properties, required, additionalProperties,
 * items, enum, min/maxLength, minimum/maximum. Anything outside the subset is
 * ignored rather than rejected, so richer provider-side schemas still work.
 */

type Schema = Record<string, unknown>;

export class ArgumentError extends Error {}

export function validateArgs(schema: Schema, args: unknown): asserts args is Record<string, unknown> {
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    throw new ArgumentError("Tool arguments must be a JSON object.");
  }
  const obj = args as Record<string, unknown>;
  const properties = (schema.properties ?? {}) as Record<string, Schema>;
  const required = (schema.required ?? []) as string[];

  for (const key of required) {
    if (obj[key] === undefined) throw new ArgumentError(`Missing required argument: ${key}`);
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(obj)) {
      if (!(key in properties)) throw new ArgumentError(`Unexpected argument: ${key}`);
    }
  }
  for (const [key, value] of Object.entries(obj)) {
    const propSchema = properties[key];
    if (propSchema) validateValue(propSchema, value, key);
  }
}

function validateValue(schema: Schema, value: unknown, path: string): void {
  const type = schema.type as string | undefined;
  if (type) {
    const ok =
      (type === "string" && typeof value === "string") ||
      (type === "number" && typeof value === "number") ||
      (type === "integer" && Number.isInteger(value)) ||
      (type === "boolean" && typeof value === "boolean") ||
      (type === "array" && Array.isArray(value)) ||
      (type === "object" && value !== null && typeof value === "object" && !Array.isArray(value));
    if (!ok) throw new ArgumentError(`Argument ${path} must be of type ${type}.`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    throw new ArgumentError(`Argument ${path} must be one of: ${schema.enum.join(", ")}`);
  }
  if (typeof value === "string") {
    const max = schema.maxLength as number | undefined;
    if (max !== undefined && value.length > max) {
      throw new ArgumentError(`Argument ${path} exceeds maxLength ${max}.`);
    }
    const min = schema.minLength as number | undefined;
    if (min !== undefined && value.length < min) {
      throw new ArgumentError(`Argument ${path} is shorter than minLength ${min}.`);
    }
  }
  if (typeof value === "number") {
    const min = schema.minimum as number | undefined;
    const max = schema.maximum as number | undefined;
    if (min !== undefined && value < min) throw new ArgumentError(`Argument ${path} must be >= ${min}.`);
    if (max !== undefined && value > max) throw new ArgumentError(`Argument ${path} must be <= ${max}.`);
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, i) => validateValue(schema.items as Schema, item, `${path}[${i}]`));
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value) && schema.type === "object") {
    validateArgs(schema, value);
  }
}
