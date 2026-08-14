import express from 'express';
import * as zod from 'zod';
import 'dotenv/config';
import OpenAI from 'openai';
import { readFile } from 'fs/promises';

const app = express();
const port = 3000;

app.use(express.json());

const changelogSchema = zod.object({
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

app.post('/changelog', async (req, res) => {
  // Handle changelog submission
  const result = changelogSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).send({
      error: result.error.issues[0].message
    });
  }

  if (process.env.LLM_STUB === '1') {
    return res.send({ message: "STUB_MODE -> feat(auth): add Google OAuth login" });
  }

  try {
    const response = await openai.chat.completions.create({
      model: process.env.LLM_MODEL,
      temperature: 0,
      messages: [
        { role: "developer", content: prompt },
        { role: "user", content: `Generate a changelog entry for the following commit: ${req.body.commit}` }
      ],
    });

    // `response` shape: response.choices[0].message.content
    const message = response?.choices?.[0]?.message?.content;
    if (!message) {
      return res.status(502).send({ error: 'Invalid response from LLM' });
    }

    return res.send({ message });
  }
  catch (err) {
    console.error('LLM error', err);
    return res.status(500).send({ error: 'LLM request failed' });
  }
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
   const result = changelogSchema.safeParse(req.body);

  if (!result.success) {
    return res.status(400).send({
      error: result.error.issues[0].message
    });
  }

  if (process.env.LLM_STUB === '1') {
    return res.send({ message: "STUB_MODE -> feat(auth): add Google OAuth login" });
  }

  const response = await openai.chat.completions.create({
    model: process.env.LLM_MODEL,
    temperature: 0,
    messages: [
        {role : "developer", content: prompt},
        { role: "user", content: `Generate a changelog entry for the following commit: ${req.body.commit}` }
    ],
   });
   console.log('LLM response', response);

   return res.send(response.choices[0].message.content);
});


app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});