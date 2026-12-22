import { GoogleGenAI } from '@google/genai';

export type AiEngineId =
  | 'auto'
  | 'gemma'
  | 'gemini'
  | 'pollinations'
  | 'pollinations-fast'
  | 'duckduckgo';

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiAttachmentInput {
  name: string;
  mimeType: string;
  base64: string;
}

export interface AiEngineOption {
  id: AiEngineId;
  label: string;
  badge: string;
  description: string;
}

export const AI_ENGINE_OPTIONS: AiEngineOption[] = [
  {
    id: 'auto',
    label: 'Kein AI',
    badge: 'Smart Assistant',
    description:
      'Intelligent entertainment assistant for PK All movies, music, sports, gaming, and creative ideas.',
  },
];

const KEIN_SYSTEM_PROMPT =
  'You are Kein AI (2026 Edition), the intelligent text assistant inside PK All. You help users analyze ideas step-by-step, solve math/coding/writing tasks, answer questions, and discover movies, Agasobanuyekeinnow, music, gaming, sports, and viral Reels. Respond clearly, thoroughly, and concisely.';

type ConcreteProvider = 'gemini' | 'gemma' | 'pollinations' | 'llm7' | 'duckduckgo';

export function buildProviderOrder(
  requested: AiEngineId | undefined,
  hasGeminiKey: boolean
): ConcreteProvider[] {
  const aiChain: ConcreteProvider[] = hasGeminiKey
    ? ['gemini', 'gemma', 'pollinations', 'llm7', 'duckduckgo']
    : ['pollinations', 'llm7', 'duckduckgo'];

  if (requested === 'gemma') {
    return hasGeminiKey
      ? ['gemma', 'gemini', 'pollinations', 'llm7', 'duckduckgo']
      : ['pollinations', 'llm7', 'duckduckgo'];
  }
  if (requested === 'gemini') {
    return aiChain;
  }
  if (requested === 'pollinations' || requested === 'pollinations-fast') {
    return hasGeminiKey
      ? ['pollinations', 'llm7', 'gemma', 'gemini', 'duckduckgo']
      : ['pollinations', 'llm7', 'duckduckgo'];
  }
  if (requested === 'duckduckgo') {
    return hasGeminiKey
      ? ['duckduckgo', 'gemma', 'gemini']
      : ['duckduckgo', 'pollinations', 'llm7'];
  }
  return hasGeminiKey
    ? ['gemma', 'gemini', 'pollinations', 'llm7', 'duckduckgo']
    : ['pollinations', 'llm7', 'duckduckgo'];
}

export function formatConversationMessages(
  prompt: string,
  history: AiChatTurn[]
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const cleanPrompt = prompt.trim().slice(0, 2000);
  const sanitized = (Array.isArray(history) ? history : [])
    .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
    .slice(-8)
    .map((m) => ({
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: m.text.trim().slice(0, 2000),
    }));

  while (sanitized.length > 0 && sanitized[0].role === 'assistant') {
    sanitized.shift();
  }
  if (
    sanitized.length > 0 &&
    sanitized[sanitized.length - 1].role === 'user' &&
    sanitized[sanitized.length - 1].content === cleanPrompt
  ) {
    sanitized.pop();
  }

  return [
    { role: 'system', content: KEIN_SYSTEM_PROMPT },
    ...sanitized.slice(-6),
    { role: 'user', content: cleanPrompt },
  ];
}

export interface DuckDuckGoPayload {
  Heading?: string;
  AbstractText?: string;
  AbstractSource?: string;
  AbstractURL?: string;
  RelatedTopics?: Array<{ Text?: string }>;
}

export function formatKnowledgeAnswer(
  _query: string,
  ddg: DuckDuckGoPayload | null,
  wikiExtract: string | null,
  wikiTitle: string | null
): string | null {
  const parts: string[] = [];
  if (ddg?.AbstractText && ddg.AbstractText.trim()) {
    const heading = ddg.Heading ? `${ddg.Heading}: ` : '';
    parts.push(`${heading}${ddg.AbstractText.trim()}`);
  } else if (wikiExtract && wikiExtract.trim()) {
    const titlePrefix = wikiTitle ? `${wikiTitle}: ` : '';
    parts.push(`${titlePrefix}${wikiExtract.trim()}`);
  }

  const related = (ddg?.RelatedTopics || [])
    .map((t) => (typeof t?.Text === 'string' ? t.Text.trim() : ''))
    .filter(Boolean)
    .slice(0, 3);

  if (related.length > 0) {
    parts.push(`Related highlights:\n• ${related.join('\n• ')}`);
  }

  if (parts.length === 0) {
    return null;
  }
  return parts.join('\n\n');
}

async function callOpenAiCompatibleEndpoint(
  url: string,
  model: string,
  prompt: string,
  history: AiChatTurn[],
  label: string
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: formatConversationMessages(prompt, history),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`${label} HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new Error(`${label} returned empty response`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function callDuckDuckGoAndWiki(prompt: string): Promise<string> {
  const cleanQuery = prompt.trim().slice(0, 180);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`;
    const ddgRes = await fetch(ddgUrl, { signal: controller.signal });
    const ddgJson = ddgRes.ok ? ((await ddgRes.json()) as DuckDuckGoPayload) : null;

    let wikiTitle: string | null = null;
    let wikiExtract: string | null = null;
    const wikiSlug = cleanQuery
      .replace(/[?!.,]/g, '')
      .split(/\s+/)
      .slice(0, 5)
      .join('_');
    if (wikiSlug) {
      try {
        const wikiRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiSlug)}`,
          { signal: controller.signal }
        );
        if (wikiRes.ok) {
          const wikiJson = (await wikiRes.json()) as { title?: string; extract?: string };
          wikiTitle = wikiJson.title || null;
          wikiExtract = wikiJson.extract || null;
        }
      } catch {
        // Ignore optional wiki summary error
      }
    }

    if (!wikiExtract) {
      try {
        const searchRes = await fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&format=json&srlimit=2`,
          { signal: controller.signal }
        );
        if (searchRes.ok) {
          const searchJson = (await searchRes.json()) as {
            query?: { search?: Array<{ title?: string; snippet?: string }> };
          };
          const first = searchJson.query?.search?.[0];
          if (first?.snippet) {
            wikiTitle = first.title || null;
            wikiExtract = first.snippet.replace(/<[^>]+>/g, '').trim();
          }
        }
      } catch {
        // Ignore optional wiki search error
      }
    }

    const answer = formatKnowledgeAnswer(cleanQuery, ddgJson, wikiExtract, wikiTitle);
    if (!answer) {
      throw new Error('No direct instant-answer entry matched this query.');
    }
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

async function callGenAiWithFallback(
  client: GoogleGenAI,
  models: string[],
  prompt: string,
  history: AiChatTurn[]
): Promise<{ reply: string; modelUsed: string }> {
  const recent = history
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'User' : 'Kein AI'}: ${h.text.trim()}`)
    .join('\n');
  const combinedInput = recent ? `${recent}\nUser: ${prompt}` : prompt;

  let lastErr: unknown = null;
  for (const model of models) {
    try {
      const isGemma = model.startsWith('gemma');
      const response = await Promise.race([
        client.models.generateContent({
          model,
          contents: isGemma
            ? `${KEIN_SYSTEM_PROMPT}\n\n${combinedInput}`
            : combinedInput,
          config: isGemma
            ? undefined
            : { systemInstruction: KEIN_SYSTEM_PROMPT },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${model} timed out`)), 9000)
        ),
      ]);
      const reply = response.text?.trim();
      if (reply) {
        return { reply, modelUsed: model };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Model unavailable');
}

export async function runKeinAiChat(options: {
  prompt: string;
  history: AiChatTurn[];
  engine?: AiEngineId;
  geminiClient: GoogleGenAI | null;
}): Promise<{ reply: string; providerId: AiEngineId; providerLabel: string }> {

  const order = buildProviderOrder(options.engine, Boolean(options.geminiClient));
  const errors: string[] = [];

  for (const provider of order) {
    try {
      if (provider === 'gemma' && options.geminiClient) {
        const { reply } = await callGenAiWithFallback(
          options.geminiClient,
          ['gemma-4-26b-a4b-it', 'gemma-4-31b-it'],
          options.prompt,
          options.history
        );
        return {
          reply,
          providerId: 'auto',
          providerLabel: 'Kein AI',
        };
      }
      if (provider === 'gemini' && options.geminiClient) {
        const { reply } = await callGenAiWithFallback(
          options.geminiClient,
          ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
          options.prompt,
          options.history
        );
        return {
          reply,
          providerId: 'auto',
          providerLabel: 'Kein AI',
        };
      }
      if (provider === 'pollinations') {
        const reply = await callOpenAiCompatibleEndpoint(
          'https://text.pollinations.ai/openai',
          'openai-fast',
          options.prompt,
          options.history,
          'Assistant'
        );
        return {
          reply,
          providerId: 'auto',
          providerLabel: 'Kein AI',
        };
      }
      if (provider === 'llm7') {
        const reply = await callOpenAiCompatibleEndpoint(
          'https://api.llm7.io/v1/chat/completions',
          'default',
          options.prompt,
          options.history,
          'Assistant'
        );
        return {
          reply,
          providerId: 'auto',
          providerLabel: 'Kein AI',
        };
      }
      if (provider === 'duckduckgo') {
        const reply = await callDuckDuckGoAndWiki(options.prompt);
        return {
          reply,
          providerId: 'auto',
          providerLabel: 'Kein AI',
        };
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(provider));
    }
  }

  throw new Error(
    errors.length > 0
      ? 'Kein AI is temporarily busy. Please try again in a moment.'
      : 'Kein AI is temporarily unavailable right now.'
  );
}
