# LOLIA AI Module — Complete Architecture Blueprint & Reuse Guide

> **الدليل الكامل لنظام الذكاء الاصطناعي في LOLIA (جاهز للنقل إلى أي مشروع آخر)**
>
> This document explains every layer of LOLIA's production AI system and pairs with the standalone, domain-agnostic starter kit in [`templates/lolia-ai-kit/`](../templates/lolia-ai-kit/). Zero secrets or API keys appear anywhere in this guide or template folder.

---

## 1. Architecture Overview & File Map (`خريطة النظام`)

LOLIA's AI is **NOT** a raw wrapper around a single LLM prompt. It is a **5-layer grounded, multi-provider decision & learning architecture** designed for high reliability, zero hallucinations on critical facts, free-tier resilience, and continuous user-taught learning without needing a vector database.

```mermaid
flowchart TD
    UI["Client UI / Caller"] --> API["API Layer\n/analyze · /chat · /consensus · /coach · /test"]
    UI --> ING["Knowledge Ingestion\n/knowledge · /analyze-url · /analyze-file"]
    ING --> EXT["Extractors\nYouTube (Gemini Video) · TikTok (TikWM + SSRF) · unpdf · Whisper"]
    EXT --> DIST["LLM Distillation + Anti-Hallucination Gate"]
    DIST --> DB[("Supabase Postgres + Forced RLS\nstrategy_knowledge / ai_knowledge_modules")]
    DB --> RET["Priority-Reserved Retriever\nUser Rules First"]
    RET --> API
    API --> GW["Multi-Provider AI Gateway\nGroq -> NVIDIA NIM -> Gemini -> OpenCode -> Custom"]
    GW --> PARSE["<think> Stripper + Balanced JSON + Zod"]
    PARSE --> GUARD["Safety & Grounding Guardrails\nVerdict Clamp · Confidence Clamp · Fact/Price Guard"]
    GUARD --> UI
```

### Complete Production File Inventory (LOLIA Source)

| Layer | File | Responsibility | Reuse As |
|---|---|---|---|
| **Core Gateway** | `src/lib/ai/providers.ts` | Multi-provider model catalog, OpenAI-compatible adapter, `<think>` stripping, balanced JSON extractor, timeout composition | `templates/lolia-ai-kit/aiGateway.ts` |
| **Core Analyst** | `src/lib/ai/geminiAnalyst.ts` | Failover queue, 32s deadline budget, 30s LRU cache, Zod output contract, verdict/confidence clamping, price hallucination guard | `templates/lolia-ai-kit/structuredAnalyst.ts` |
| **Knowledge Core** | `src/lib/knowledge/types.ts` | `StrategyModule` shape & scopes | `templates/lolia-ai-kit/knowledgeBrain.ts` |
| **Knowledge Core** | `src/lib/knowledge/retriever.ts` | Priority-reserved dynamic RAG selector & prompt formatter | `templates/lolia-ai-kit/knowledgeBrain.ts` |
| **Knowledge Domain** | `src/lib/knowledge/builtinStrategies.ts` | Built-in default domain rules | Replace with your project's defaults |
| **Knowledge Domain** | `src/lib/knowledge/strategyCompiler.ts` | Compiles natural-language rules (AR/EN) into deterministic runtime checks | Adapt regex rules to your domain |
| **Media Extractor** | `src/lib/knowledge/videoExtractor.ts` | YouTube oEmbed + Innertube captions, TikTok short-link resolver + TikWM + SSRF allowlist, `detectPlaceholderRules` | Copy & extend per source platform |
| **API: Analyze** | `src/app/api/ai/analyze/route.ts` | Structured analysis + server cross-verification + snapshot logging | Copy pattern |
| **API: Chat/Vision** | `src/app/api/ai/chat/route.ts` | Multi-turn Co-Pilot + base64 image vision routing | Uses `callVisionChat` in kit |
| **API: Consensus** | `src/app/api/ai/consensus/route.ts` | Parallel 2-model committee (`Promise.allSettled`) + Devil's Advocate objection | Uses `runTwoModelConsensus` in kit |
| **API: Coach** | `src/app/api/ai/coach/route.ts` | Audits historical outcomes and proposes new structured rules to feed back into the Brain | Copy pattern |
| **API: Test** | `src/app/api/ai/test/route.ts` | 1-click live connectivity, HTTP status, latency & JSON compliance tester | Uses `testProviderConnection` in kit |
| **API: Knowledge CRUD** | `src/app/api/knowledge/route.ts` | Authenticated CRUD with graceful `local` fallback if DB table isn't migrated | Copy pattern |
| **API: URL Ingest** | `src/app/api/knowledge/analyze-url/route.ts` | YouTube multimodal watching + TikTok auto-transcription (Whisper URL -> buffer -> Gemini MP4) | Copy pattern (`maxDuration = 60`) |
| **API: File Ingest** | `src/app/api/knowledge/analyze-file/route.ts` | PDF magic-byte check + `unpdf` + Groq `whisper-large-v3-turbo` audio/video (4 MB cap) | Copy pattern (`maxDuration = 60`) |
| **Database** | `supabase/migrations/0002_strategy_knowledge.sql` | Postgres table with `bigint identity` PK, `CHECK` constraints, composite index, forced RLS | `templates/lolia-ai-kit/schema.sql` |

---

## 2. Packages & Environment Variables (`الحزم ومتغيرات البيئة`)

Install only what you use:

```bash
# Required by templates/lolia-ai-kit/
npm install zod @google/genai

# Optional: if persisting Knowledge Brain in Supabase
npm install @supabase/supabase-js @supabase/ssr

# Optional: if extracting text from uploaded PDFs
npm install unpdf
```

Copy [`templates/lolia-ai-kit/.env.example`](../templates/lolia-ai-kit/.env.example) to `.env.local` in your new project:

| Variable | Required? | Purpose & Free-Tier Source |
|---|---|---|
| `GROQ_API_KEY` | Recommended primary | Ultra-fast free inference (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `allam-2-7b`) + `whisper-large-v3-turbo` audio transcription (`https://console.groq.com/keys`). |
| `NVIDIA_API_KEY` | Recommended backup | Independent free-tier NIM backup & vision model (`nvidia/nemotron-3.5-super-vl-120b-a12b`, `https://build.nvidia.com`). |
| `GEMINI_API_KEY` | Optional (needed for YouTube video watching) | Google Gemini Helium (`gemini-helium`) direct video URL multimodal ingestion & structured JSON (`https://aistudio.google.com/apikey`). |
| `GOOGLE_GENAI_USE_VERTEXAI` | Optional | Set `true` only when routing through Vertex AI Express (`models.generateContent` instead of `interactions.create`). |
| `OPENCODE_API_KEY` | Optional | Paid/BYOK credits only — note free-tier OpenCode models return HTTP 429 outside the official OpenCode app. |
| `AI_CUSTOM_BASE_URL` / `AI_CUSTOM_API_KEY` / `AI_CUSTOM_MODEL` | Optional | Any OpenAI-compatible server (OpenRouter, DeepSeek, Ollama, vLLM, LM Studio). |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Optional | Persistent multi-user Knowledge Brain with Postgres RLS. |

---

## 3. Layer 1 — Multi-Provider AI Gateway (`بوابة المزوّدين المتعددة`)

Implemented in `src/lib/ai/providers.ts` and generalized in `templates/lolia-ai-kit/aiGateway.ts`.

### Why a Unified Adapter Matters
Different "OpenAI-compatible" providers silently break if you send identical payloads. LOLIA already solved these real-world quirks:

1. **Groq (`https://api.groq.com/openai/v1`)**
   - Uses `max_completion_tokens` (not `max_tokens`).
   - Supports strict `response_format: { type: 'json_object' }` on GPT-OSS & Qwen — **disable it** for `allam-2-7b`.
2. **NVIDIA NIM (`https://integrate.api.nvidia.com/v1`)**
   - Uses `max_tokens` (not `max_completion_tokens`).
   - Reasoning models emit long `<think>` blocks that slow responses or truncate JSON. Passing `chat_template_kwargs: { enable_thinking: false }` (`shouldDisableNvidiaThinking`) cuts latency dramatically.
   - Some models put output inside `message.reasoning_content` when `message.content` is empty — we inspect `reasoning_content` for a balanced JSON object as a fallback.
3. **Google Gemini (`@google/genai`)**
   - Supports direct Gemini API (`ai.interactions.create` with `response_format.schema`) and Vertex AI Express (`ai.models.generateContent` with `responseJsonSchema`).
   - Wrapped in `Promise.race` with timeout + `AbortSignal` cleanup.
4. **OpenCode (`https://opencode.ai/inference/openai/v1`)**
   - Free-tier models are app-gated and return `HTTP 429` from third-party servers. Our tester surfaces an actionable hint pointing users to credits/BYOK or Groq.
5. **Reasoning-Safe JSON Extractor (`extractJsonObject`)**
   - Strips **closed** (`<think>...</think>`) AND **unclosed** (`<think>...EOF`) reasoning blocks.
   - Strips markdown fences (` ```json ... ``` `).
   - Walks the string with a **string-aware balanced brace scanner** to pull the first valid top-level JSON object even when surrounded by prose.
6. **Clean Cancellation & Truncation Detection**
   - Combines caller `request.signal` + per-attempt timeout using `AbortSignal.any(...)`.
   - Rejects responses with `finish_reason === 'length'` so truncated JSON never causes silent corruption.

---

## 4. Layer 2 — Structured Analyst, Failover & Anti-Hallucination Guardrails

Implemented in `src/lib/ai/geminiAnalyst.ts` and generalized in `templates/lolia-ai-kit/structuredAnalyst.ts`.

### Ordered Failover Queue with Shared Deadline
```
Requested Provider/Model
   -> Groq: openai/gpt-oss-120b
   -> NVIDIA: nvidia/nemotron-3.5-super-vl-120b-a12b
   -> Groq: qwen/qwen3.8-27b
   -> Deterministic Local Fallback (app never crashes)
```
- Shares a single **32-second overall budget** (`overallBudgetMs`).
- Skips providers without configured API keys and deduplicates attempts.
- Stops early if remaining budget ≤ 1.5s or caller aborted.
- Records exact `failoverUsed` trace (e.g., `nvidia/glm-5.3-flash -> groq/openai/gpt-oss-120b`) for observability.

### Bounded In-Memory TTL Cache
- Max `100` entries (expired entries pruned on write, oldest evicted first — prevents serverless memory leaks).
- 30-second TTL keyed by `provider:model:fnv1aHash(prompt + rules + context)`.

### Anti-Hallucination & Safety Guardrail Pattern
Never let an LLM directly execute risky actions or invent numbers:
1. **Zod Schema Validation** — rejects malformed JSON or out-of-range fields.
2. **Action/Verdict Clamping** — AI can **downgrade** a risky recommendation to `WAIT` / `NEUTRAL` / `MANUAL_REVIEW`, never flip direction or bypass hard business/risk rules.
3. **Confidence Clamping** — bounds AI confidence within `±12` of the deterministic score (and caps at `65%` when waiting).
4. **Numeric Grounding Guard (`containsHallucinatedPrice` + `normalizeArabicDigits`)** — normalizes Arabic-Indic digits (`٠-٩`, `۰-۹`) and separators (`٬`, `٫`), scans text for numeric claims, exempts years/timestamps/small mentions, and replaces any field containing an out-of-range invented number with the verified deterministic fallback.

---

## 5. Layer 3 — Specialized AI Endpoints (`نقاط النهاية المتخصصة`)

| Endpoint | Pattern | Why It's Valuable in Any App |
|---|---|---|
| `POST /api/ai/analyze` | Deterministic engine output → LLM enrichment → guardrail clamp → verified snapshot logging | Grounded decisions where AI explains, critiques, and prioritizes without fabricating numbers. |
| `POST /api/ai/chat` | Multi-turn conversation + optional `imageDataUrl` vision routing (`qwen/qwen3.8-27b` → `nemotron-3.5-super-vl-120b-a12b`) | Context-aware Co-Pilot that sees both live app state AND uploaded screenshots. |
| `POST /api/ai/consensus` | Fires Groq 120B + NVIDIA 120B in parallel via `Promise.allSettled`, asks each for a **Devil's Advocate** objection | Forces conservative default (`SPLIT`) whenever two independent frontier models disagree. |
| `POST /api/ai/coach` | Feeds recent outcomes/mistakes into AI and asks for a structured `suggestedRule` JSON | Closes the learning loop: one click injects the proposed improvement into the Knowledge Brain. |
| `GET / POST /api/ai/test` | Lists configured providers + sends minimal JSON ping to any catalog model | Gives users instant visibility into key validity, HTTP status, latency (ms), and JSON validity. |

---

## 6. Layer 4 — Teachable Knowledge Brain (Dynamic RAG Without a Vector DB)

Most apps do **not** need embeddings or a vector DB for 10–50 curated SOPs/playbooks/books. LOLIA stores distilled rules in Postgres (`strategy_knowledge`) and injects the most relevant rules right into every prompt.

### Key Design Decisions
1. **Priority-Reserved Slot Selection (`selectActiveKnowledge` / `selectActiveStrategies`)**
   - Filters by `enabled`, `domainScope` (`ALL` or match), and `contextTag` (`ALL` or match).
   - **Reserves top slots for user-taught modules** so custom books/videos are never crowded out by built-in defaults.
   - Tags each module `[USER LEARNED RULE N] id="..."` so the AI explicitly prioritizes and cites them.
2. **Database Security (`schema.sql`)**
   - `bigint generated always as identity primary key`
   - `text` with `check` constraints instead of rigid enums
   - Composite index `(user_id, enabled, domain_scope)`
   - `enable row level security` + `force row level security`
   - Per-operation policies using `(select auth.uid()) = user_id` (initplan cached by Postgres).
3. **Graceful Local Fallback**
   - When Postgres table isn't migrated yet (`42P01` or `PGRST205`), `/api/knowledge` returns `{ dbReady: false, mode: 'local' }` so the frontend continues working seamlessly via `localStorage`.
4. **Natural-Language Rule Compiler Pattern (`strategyCompiler.ts`)**
   - Parses recurring domain keywords (bilingual AR/EN) from saved rules into deterministic boolean checks + parameters so user rules don't just influence prose — they drive live UI checklists and alerts.

---

## 7. Layer 5 — Multimodal Ingestion Pipelines (Video, Audio, PDF)

### YouTube URL Ingestion (`/api/knowledge/analyze-url`)
1. **Primary (Cloud-Safe):** Send canonical YouTube URL directly to **Gemini Helium** (`{ type: 'video', uri }`) so Google watches the audio + on-screen visuals directly (immune to datacenter IP caption blocks).
2. **Fallback:** Public Innertube player API (`ANDROID` → `IOS` client) caption tracks ordered `ar → en → others`, validated against an HTTPS Google/YouTube host allowlist.
3. **Metadata:** Official YouTube oEmbed (`title`, `author`, `thumbnail`).

### TikTok URL Ingestion (`/api/knowledge/analyze-url` + `videoExtractor.ts`)
1. Manually follow short links (`vt.tiktok.com` / `vm.tiktok.com`, max 3 hops, strict TikTok HTTPS host check).
2. Fetch oEmbed metadata + public TikWM JSON lookup (`play` MP4 / `music` MP3).
3. **Strict SSRF Allowlist (`isAllowedTikTokMediaUrl`)**: HTTPS only, empty port, blocks localhost/IPv4/IPv6 literals, allows only verified TikTok CDN suffixes + `tikwm.com`.
4. **3-Tier Transcription Pipeline:**
   - **Fast path:** Pass the allowlisted CDN URL directly to Groq `whisper-large-v3-turbo` (`FormData.append('url', mediaUrl)`) so Groq's servers fetch & transcribe it (avoids local/edge CDN timeouts).
   - **Buffer fallback:** Download with hard 12 MB streaming byte cap and upload binary `file` to Groq Whisper.
   - **Visual clip fallback:** If silent/on-screen text only, send capped ≤ 6 MB MP4 inline to Gemini Helium.

### Document & Media Upload (`/api/knowledge/analyze-file`)
- Hard `4 MB` limit (stays safely under Vercel's 4.5 MB serverless body limit).
- PDFs verified by **magic bytes** (`%PDF`, `0x25 0x50 0x44 0x46`) before extracting text with `unpdf`.
- Audio/video (`.mp4`, `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg`) transcribed via Groq `whisper-large-v3-turbo`.

### Anti-Hallucination Distillation Gate (`detectPlaceholderRules`)
- **Refuses** to run text distillation on bare titles without real transcript/notes (`>= 60` user notes, or `>= 80/250` transcript chars).
- Rejects AI output containing filler phrases like `"presented in the video"`, `"as explained in the video"`, `"اتبع الفيديو"` — forcing honest `needsNotes: true` feedback instead of fake rules.

---

## 8. Step-by-Step Transplant Guide (`خطوات النقل إلى أي مشروع جديد`)

1. **Copy the kit folder:** Copy `templates/lolia-ai-kit/` into `src/lib/ai-kit/` (or any folder) in your target project.
2. **Install dependencies:** `npm install zod @google/genai` (add `unpdf`, `@supabase/supabase-js` if needed).
3. **Set environment variables:** Copy `templates/lolia-ai-kit/.env.example` → `.env.local` and paste at least `GROQ_API_KEY` (and optionally `NVIDIA_API_KEY`, `GEMINI_API_KEY`).
4. **Create the DB table (optional):** Run `templates/lolia-ai-kit/schema.sql` in Supabase SQL Editor.
5. **Define your domain Zod schema + system prompt:** Replace LOLIA's trading verdict/setup fields with your app's exact output shape (examples below).
6. **Add your deterministic `guardrail` + `fallback`:** Clamp risky fields and validate any cited IDs/numbers against verified server state.
7. **Set Vercel function timeouts:** Add `export const maxDuration = 30;` on AI routes and `export const maxDuration = 60;` on media/URL ingestion routes.

### Domain Adaptation Map

| LOLIA Concept | SaaS / Support Bot | E-Commerce Ops | Legal / Compliance | Medical Triage Helper |
|---|---|---|---|---|
| `symbol` (`domainScope`) | Product / Plan | Category / Region | Jurisdiction | Specialty |
| `regime` (`contextTag`) | Ticket Severity | Demand Season | Case Stage | Urgency Level |
| `strategy_knowledge` | Support SOPs & Policies | Pricing / Promo Playbooks | Clause Guidelines | Clinical Protocols |
| `verdict` | `AUTO_REPLY` / `ESCALATE` | `RESTOCK` / `HOLD` / `DISCOUNT` | `APPROVE` / `FLAG` | `ROUTINE` / `REFER` |
| `containsHallucinatedPrice` | Verify invoice/plan amounts | Verify SKU prices/margins | Verify dates/statute IDs | Verify dosing/lab ranges |

---

## 9. Quick-Start Usage Examples (`أمثلة جاهزة`)

### A. Structured AI Call with Failover, Cache & Guardrail

```ts
import { z } from 'zod';
import {
  formatKnowledgeForPrompt,
  selectActiveKnowledge,
  type KnowledgeModule,
} from './ai-kit/knowledgeBrain';
import { runStructuredAi } from './ai-kit/structuredAnalyst';

const triageSchema = z.object({
  action: z.enum(['AUTO_REPLY', 'ESCALATE', 'WAIT']),
  confidence: z.number().min(0).max(100),
  summary: z.string(),
  replyDraft: z.string(),
  citedRuleIds: z.array(z.string()).default([]),
});

export async function triageTicket(
  ticketText: string,
  allRules: KnowledgeModule[],
  hardEscalate: boolean,
) {
  const activeRules = selectActiveKnowledge(allRules, {
    domainScope: 'SUPPORT',
    contextTag: hardEscalate ? 'ESCALATION' : 'ALL',
    maxCount: 8,
  });

  return runStructuredAi({
    systemPrompt: [
      'You are a support triage assistant. Reply with ONLY valid JSON.',
      'Keys: action ("AUTO_REPLY"|"ESCALATE"|"WAIT"), confidence (0-100), summary, replyDraft, citedRuleIds.',
      `ACTIVE_RULES:\n${formatKnowledgeForPrompt(activeRules)}`,
    ].join('\n\n'),
    userPrompt: ticketText,
    schema: triageSchema,
    guardrail: (out) => ({
      ...out,
      // Safety rule: AI can never override a mandatory escalation
      action: hardEscalate ? 'ESCALATE' : out.action,
      confidence: Math.round(Math.min(95, Math.max(15, out.confidence))),
    }),
    fallback: () => ({
      action: hardEscalate ? 'ESCALATE' : 'WAIT',
      confidence: 50,
      summary: 'Fallback triage (AI unavailable).',
      replyDraft: 'Thanks for reaching out — a specialist will review your request shortly.',
      citedRuleIds: [],
    }),
    cacheKeyPrefix: 'support-triage',
  });
}
```

### B. Multi-Turn Chat + Screenshot Vision

```ts
import { callVisionChat } from './ai-kit/aiGateway';

const res = await callVisionChat({
  systemPrompt: 'You are a helpful product specialist. Reference visible UI errors accurately.',
  messages: [{ role: 'user', content: 'Why did this checkout fail?' }],
  imageDataUrl: 'data:image/png;base64,...', // optional
});
// res => { ok, reply, provider, model, latencyMs, usedVision, error }
```

### C. Parallel 2-Model Consensus Committee

```ts
import { z } from 'zod';
import { runTwoModelConsensus } from './ai-kit/structuredAnalyst';

const voteSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'REVIEW']),
  reason: z.string(),
  objection: z.string(), // Devil's advocate
});

const committee = await runTwoModelConsensus({
  systemPrompt:
    'Reply ONLY JSON: {"decision":"APPROVE"|"REJECT"|"REVIEW","reason":"...","objection":"..."}',
  userPrompt: 'Review refund request #4921 for $850 (used for 18 days).',
  voteSchema,
  getDecisionKey: (v) => v.decision,
});
// committee.agreement === 'AGREED' | 'SPLIT' | 'SINGLE'
```

### D. Distill User Knowledge from Raw Notes / PDF / Transcript

```ts
import { distillKnowledgeFromText } from './ai-kit/knowledgeBrain';

const learned = await distillKnowledgeFromText({
  sourceName: 'Refund Policy v3.pdf',
  content: '...extracted PDF or transcript text (>= 60 chars)...',
});
// Save learned.knowledge into Supabase `ai_knowledge_modules`
```

### E. 1-Click Provider Diagnostics

```ts
import { testProviderConnection } from './ai-kit/aiGateway';

const check = await testProviderConnection('groq', 'openai/gpt-oss-120b');
// check => { ok, provider, model, statusCode, latencyMs, jsonValid, preview, errorDetail }
```

---

## 10. Production Security, Vercel Limits & Lessons Learned

- **Auth & Secret Hygiene:** Always protect `/api/ai/*` and `/api/knowledge/*` behind an auth guard. Keep all keys strictly server-side (never prefix with `NEXT_PUBLIC_`). Commit only `.env.example`.
- **SSRF Protection:** Whenever accepting user URLs or following redirects to media CDNs, use `redirect: 'manual'`, verify `https:` and empty port, block IPs/localhost, and match against an explicit hostname allowlist (see `isAllowedTikTokMediaUrl`).
- **Serverless Limits (Vercel):**
  - Body size limit is ~4.5 MB → cap file uploads at **4 MB**.
  - Set `export const maxDuration = 60;` on media/URL routes and `30` on chat/analyze routes.
  - Stream-cap external downloads with `reader.read()` byte counting so oversized files abort before exhausting RAM.
- **Avoid Silent AI Failures:**
  - Always check `finish_reason === 'length'`.
  - Always strip `<think>` blocks before `JSON.parse`.
  - Always validate parsed JSON with **Zod** and provide a deterministic fallback.
- **Don't Let LLMs Fabricate Facts:** Keep calculations (scores, totals, prices, permissions) deterministic in TypeScript; let the AI synthesize, explain, critique, and draft within verified bounds.
