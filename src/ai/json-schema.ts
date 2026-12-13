import { z } from 'zod'

/**
 * Every provider's structured-output parameter wants a plain JSON Schema
 * object, not a Zod schema -- this is the one place that conversion
 * happens, so the schema a provider is told to follow and the schema its
 * response gets validated against (AuditTripOutputSchema.parse, etc.) can
 * never drift apart. z.toJSONSchema is zod 4's own built-in exporter.
 * $schema is stripped: Anthropic and OpenAI's docs examples don't include
 * it, and Gemini's docs say it ignores properties outside its own subset
 * anyway, so there's nothing it adds and one less thing for a provider's
 * stricter validator to possibly choke on.
 */
export function toProviderJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>
  delete jsonSchema.$schema
  return jsonSchema
}
