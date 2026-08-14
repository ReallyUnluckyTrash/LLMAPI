import express from 'express';
import * as zod from 'zod';
import 'dotenv/config';
import OpenAI from 'openai';
import { readFile } from 'fs/promises';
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

const prompt = await readFile(
  new URL("./prompts/job-v1.md", import.meta.url),
  'utf8'
);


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
        response = await openai.chat.completions.create({
        model: process.env.LLM_MODEL,
        temperature: 0,
        messages: [
            {role : "developer", content: prompt},
            {role: "user", content: commit }
        ],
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
        return res.status(500).json({
        error: "LLM request failed"
        });
    }

   return res.send(response.choices[0].message.content);
});

async function repairResponse(commit, brokenOutput, validationError, res) {
    try{
        const retryResponse =  await openai.chat.completions.create({
        model: process.env.LLM_MODEL,
        temperature: 0,
        messages: [
            {role : "developer", content: prompt},
            {role: "assistant", content:brokenOutput},
            {role: "user", content: `Your previous answer was rejected for this reason: ${validationError}
            Return only corrected JSON matching the schema. Original commit: ${commit}` }
        ],
        });

        const retryRawOutput = retryResponse[0].message.content;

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