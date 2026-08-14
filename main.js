import express from 'express';
import * as zod from 'zod';
import 'dotenv/config';

const app = express();
const port = 3000;

app.use(express.json());

const changelogSchema = zod.object({
  commit: zod.string().min(1).max(72)
});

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

app.post('/tasks', (req, res) => {
  const title = req.body.title;
  if (!title) {
    return res.status(400).send({ error: 'Title is required' });
  }
  const newTask = {
    id: tasks.length + 1,
    title: title,
    done: false
  };
  tasks.push(newTask);
  res.status(201).send(newTask);
});

app.get('/tasks/:id', (req, res) => {
  const taskId = parseInt(req.params.id);
  const task = tasks.find(t => t.id === taskId);
  if (task) {
    res.send(task);
  }
  else {
    res.status(404).send({ error: `Task ${taskId} not found` });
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

app.post('/changelog', (req, res) => {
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
});


app.listen(port, () => {
  console.log(`Server is running at http://localhost:${port}`);
});