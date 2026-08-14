export function extractJson(text) {
  let cleaned = text.trim();

  // Remove ```json ... ``` or ``` ... ```
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "");
  cleaned = cleaned.replace(/\s*```$/i, "");

  // Find the first JSON object
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");

  if (start === -1 || end === -1 || end < start) {
    throw new Error("No JSON object found in model output");
  }

  cleaned = cleaned.slice(start, end + 1);

  return JSON.parse(cleaned);
}