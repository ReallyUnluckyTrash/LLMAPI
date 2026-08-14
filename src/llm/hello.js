import OpenAI from "openai";

const openai = new OpenAI({
  apiKey: process.env.LLM_API_KEY,
  baseURL: process.env.LLM_BASE_URL,
});

const res = await openai.chat.completions.create({
    model: process.env.LLM_MODEL,
    messages: [
        { role: "user", content: "Reply with the exact word: ready" }
    ],
});

console.log(res.choices[0].message.content);