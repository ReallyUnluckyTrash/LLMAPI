import express from 'express';
import * as zod from 'zod';
import 'dotenv/config';
import OpenAI from 'openai';
import * as fs from 'fs/promises';
import { changelogSchema } from "./src/llm/schema.js";
import { extractJson } from "./src/llm/parse.js";

const app = express();
const port = 3000;

app.use(express.json());

const changelogInputSchema = zod.object({
  commit: zod.string().min(1).max(72)
});

const openai = new OpenAI({
  apiKey: process.env.LLM_API_KEY,
  baseURL: process.env.LLM_BASE_URL,
});

const prompt = await fs.readFile(
  new URL("./prompts/job-v1.md", import.meta.url),
  'utf8'
);

// Configuration
const DEFAULT_TIMEOUT_MS = 30000;
const MAX_RETRIES = 3; // initial try + 2 retries

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitter(base) {
  return base + Math.floor(Math.random() * 300);
}

class TimeoutError extends Error {}

async function callOpenAIWithRetries({ messages, model, timeout = DEFAULT_TIMEOUT_MS }) {
  // Kill switch: allow operations to be disabled via env
  if (process.env.LLM_ENABLED === 'false') {
    const err = new Error('LLM disabled via LLM_ENABLED=false');
    err.code = 'LLM_DISABLED';
    throw err;
  }

  let attempt = 0;
  let startTime;
  while (attempt < MAX_RETRIES) {
    attempt += 1;
    startTime = Date.now();

    const callPromise = openai.chat.completions.create({
      model,
      temperature: 0,
      messages,
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new TimeoutError('timeout')), timeout)
    );

    try {
      const response = await Promise.race([callPromise, timeoutPromise]);

      const durationMs = Date.now() - startTime;
      const usage = response?.usage || {};

      console.log(JSON.stringify({
        event: 'llm_call',
        prompt_version: 'job-v1.md',
        model,
        input_tokens: usage.prompt_tokens ?? null,
        output_tokens: usage.completion_tokens ?? null,
        total_tokens: usage.total_tokens ?? null,
        duration_ms: durationMs,
        attempt,
      }));

      return response;
    } catch (err) {
      const durationMs = Date.now() - startTime;

      // If the error is LLM disabled, rethrow immediately
      if (err.code === 'LLM_DISABLED') throw err;

      const status = err?.response?.status;

      // Do not retry on 4xx except 429
      if (status && [400, 401, 403].includes(status)) {
        err.retryable = false;
        throw err;
      }

      // If timeout, or 429 or 5xx -> retryable
      const shouldRetry = err instanceof TimeoutError || status === 429 || (status >= 500 && status < 600);

      console.log(JSON.stringify({
        event: 'llm_call_error',
        model,
        attempt,
        error: err.message,
        status: status ?? null,
        duration_ms: durationMs,
        retryable: !!shouldRetry,
      }));

      if (!shouldRetry || attempt >= MAX_RETRIES) {
        throw err;
      }

      // If 429 and Retry-After header present, respect it
      const retryAfter = err?.response?.headers?.['retry-after'];
      if (status === 429 && retryAfter) {
        let waitMs = 0;
        const asInt = parseInt(retryAfter, 10);
        if (!Number.isNaN(asInt)) {
          waitMs = asInt * 1000;
        } else {
          // try parse date
          const date = Date.parse(retryAfter);
          if (!Number.isNaN(date)) {
            waitMs = Math.max(0, date - Date.now());
          }
        }
        await sleep(waitMs + Math.floor(Math.random() * 300));
      } else {
        // exponential backoff: 1s,2s,4s plus jitter
        const base = Math.pow(2, attempt - 1) * 1000;
        await sleep(jitter(base));
      }
      // then retry
    }
  }
  throw new Error('Retries exhausted');
}


let tasks = [
  { id: 1, title: 'Task 1', done: false },
  { id: 2, title: 'Task 2', done: true },
  { id: 3, title: 'Task 3', done: false }
];

app.get('/', (req, res) => {
  res.send({ "name": "Task API", "version": "1.0", "endpoints": ["/tasks"] });
});

app.get('/health', (req, res) => {
  res.send({ status: 'OK' });
});

app.get('/tasks', (req, res) => {
  res.send(tasks);
});

app.put('/tasks/:id', (req, res) => {
  const taskId = parseInt(req.params.id);
  const task = tasks.find(t => t.id === taskId);
  const title = req.body.title;
  const done = req.body.done;
  
  if (title === undefined && done === undefined) {
    return res.status(400).send({ error: 'At least one of title or done is required' });
  }

  if (task) {
    task.title = title !== undefined ? title : task.title;
    task.done = done !== undefined ? done : task.done;
    res.send(task);
  }
  else {
    res.status(404).send({ error: `Task ${taskId} not found` });
  }
});

app.delete('/tasks/:id', (req, res) => {
  const taskId = parseInt(req.params.id);
  const taskIndex = tasks.findIndex(t => t.id === taskId);
  if (taskIndex !== -1) {
    tasks.splice(taskIndex, 1);
    res.status(204).send();
  }
  else {
    res.status(404).send({ error: `Task ${taskId} not found` });
  }
});

app.post('/changelog', async (req, res) => {
  // Handle changelog submission
    const result = changelogInputSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).send({
        error: result.error.issues[0].message
      });
    }

    if (process.env.LLM_STUB === '1') {
      return res.send({ message: "STUB_MODE -> feat(auth): add Google OAuth login" });
    }

    const commit = result.data.commit;

    let response;

    try {
        response = await callOpenAIWithRetries({
          model: process.env.LLM_MODEL,
          messages: [
            { role: 'developer', content: prompt },
            { role: 'user', content: commit }
          ],
          timeout: DEFAULT_TIMEOUT_MS,
        });

        const rawOutput = response.choices[0].message.content;

        let parsed;

        try{
            parsed = extractJson(rawOutput)
        } catch(error){
            return await repairResponse(commit, rawOutput, error.message, res);
        }

        const validationResult = changelogSchema.safeParse(parsed);

        if(!validationResult.success){
            return await repairResponse(
                commit,
                rawOutput,
                validationResult.error.message,
                res
            );
        }

        return res.status(200).json(validationResult.data);

    } catch (error) {
        console.error("LLM request failed:", error);

        if (error instanceof TimeoutError || error?.message === 'timeout') {
          return res.status(504).json({ error: 'LLM request timed out' });
        }

        if (error.code === 'LLM_DISABLED') {
          return res.status(503).json({ error: 'LLM features are disabled' });
        }

        return res.status(500).json({ error: 'LLM request failed' });
    }
});

async function repairResponse(commit, brokenOutput, validationError, res) {
    try{
        const retryResponse = await callOpenAIWithRetries({
          model: process.env.LLM_MODEL,
          messages: [
            { role: 'developer', content: prompt },
            { role: 'assistant', content: brokenOutput },
            { role: 'user', content: `Your previous answer was rejected for this reason: ${validationError}\nReturn only corrected JSON matching the schema. Original commit: ${commit}` }
          ],
          timeout: DEFAULT_TIMEOUT_MS,
        });

        const retryRawOutput = retryResponse.choices[0].message.content;

         try{
            const retryParsed = extractJson(retryRawOutput);
            const retryValidation = changelogSchema.safeParse(retryParsed);

            if (!retryValidation.success){
                await quarantine({
                    input: commit,
                    output: retryRawOutput,
                    error: retryValidation.error.message
                })
                return res.status(422).json({
                    error: "LLM response failed schema validation after repair."
                })
            }

            return res.status(200).json(retryValidation.data);
        } catch(error){
            await quarantine({
                input: commit,
                output: retryRawOutput,
                error: error.message
            });
            return res.status(422).json({
                error: "LLM response was not valid JSON after repair."
            });
        }

    } catch(error){
         console.error("LLM repair request failed:", error);

        return res.status(422).json({
        error: "LLM response could not be repaired"
        });
    }
}

async function quarantine(entry) {
  await fs.mkdir("logs", { recursive: true });

  await fs.appendFile(
    "logs/quarantine.jsonl",
    JSON.stringify({
      timestamp: new Date().toISOString(),
      ...entry
    }) + "\n"
  );
}

app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});