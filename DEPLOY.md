# Deploy LOLIA (`lolia.capsolu.com`) — Vercel + Supabase

Target deployment resources:
- **GitHub:** https://github.com/onlinehaleem-oss/Lolia
- **App URL:** https://lolia.capsolu.com
- **Vercel Dashboard:** https://vercel.com/cupsdeeps-5405s-projects
- **Supabase Project:** https://supabase.com/dashboard/project/noatemyctojbrmeelgie

This portal runs out of the box with **zero API keys** (live `BTCUSDT` & `PAXGUSDT` Gold feeds, deterministic SMC structure engine, local browser position tracking). Add keys below in Vercel to unlock Gemini AI commentary, Spot XAU/USD, and cloud persistence.

---

## 1. Push Code to GitHub (`onlinehaleem-oss/Lolia`)
If pushing from a machine signed in as `CupsDeeps`, first add `CupsDeeps` as a collaborator at:
https://github.com/onlinehaleem-oss/Lolia/settings/access

(This also allows Vercel `cupsdeeps-5405s-projects` to import the repository directly.)

Then push `main`:
```powershell
git push -u origin main
```

---

## 2. Supabase Database Setup (`noatemyctojbrmeelgie`)
1. Open the **SQL Editor**: https://supabase.com/dashboard/project/noatemyctojbrmeelgie/sql/new
2. Paste and run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql).
   - Creates `profiles`, `signal_snapshots`, and `tracked_positions` with **forced Row Level Security (RLS)** and indexes.
3. Open **API Settings**: https://supabase.com/dashboard/project/noatemyctojbrmeelgie/settings/api and copy:
   - `Project URL` → `https://noatemyctojbrmeelgie.supabase.co`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key *(optional, server-only)* → `SUPABASE_SERVICE_ROLE_KEY`

---

## 3. Google Gemini AI Key
1. Create a key at [Google AI Studio](https://aistudio.google.com/apikey).
2. Set `GEMINI_API_KEY` (uses `gemini-helium` via `@google/genai` with structured JSON output).

---

## 4. Optional Spot Gold Feed (`TWELVE_DATA_API_KEY`)
- Without this key, Gold runs live 24/7 via **PAXGUSDT** (Binance Vision REST + WebSocket — free, no key, works on weekends).
- For broker Spot `XAU/USD`, get a key from [twelvedata.com](https://twelvedata.com) and set `TWELVE_DATA_API_KEY`.
- Free tier: 8 req/min, 800 req/day (personal/non-commercial), cached 30s server-side with automatic fallback to `PAXGUSDT`.

---

## 5. Import to Vercel & Bind `lolia.capsolu.com`
1. Go to https://vercel.com/cupsdeeps-5405s-projects → **Add New → Project** → import **`onlinehaleem-oss/Lolia`** (Framework: **Next.js**).
2. Add **Environment Variables**:
   - `NEXT_PUBLIC_APP_URL=https://lolia.capsolu.com`
   - `NEXT_PUBLIC_SUPABASE_URL=https://noatemyctojbrmeelgie.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<from Supabase API settings>`
   - `SUPABASE_SERVICE_ROLE_KEY=<optional, server-only>`
   - `GEMINI_API_KEY=<from Google AI Studio>`
   - `TWELVE_DATA_API_KEY=<optional>`
   - `NEXT_PUBLIC_DEFAULT_TZ=Africa/Cairo`
3. Click **Deploy**.
4. In Vercel project **Settings → Domains**, add **`lolia.capsolu.com`**.
5. In your DNS provider for `capsolu.com`, add the record shown by Vercel:
   - Type: `CNAME`
   - Name: `lolia`
   - Value: `cname.vercel-dns.com`
6. Verify live status at `https://lolia.capsolu.com/api/health`.

---

## خطوات التشغيل السريعة (بالعربية)
1. تأكد من رفع الكود إلى [onlinehaleem-oss/Lolia](https://github.com/onlinehaleem-oss/Lolia) (ولو حساب `CupsDeeps` محتاج صلاحية، أضفه كـ Collaborator في إعدادات المستودع).
2. افتح [Supabase SQL Editor](https://supabase.com/dashboard/project/noatemyctojbrmeelgie/sql/new) وشغّل محتوى `supabase/migrations/0001_init.sql`.
3. افتح [Vercel Dashboard](https://vercel.com/cupsdeeps-5405s-projects) واعمل **Import** لمشروع `Lolia` وأضف متغيرات البيئة المذكورة أعلاه.
4. اربط الدومين `lolia.capsolu.com` بسجل DNS من نوع `CNAME` (`lolia` → `cname.vercel-dns.com`).
5. افتح `https://lolia.capsolu.com` واضغط **حالة النظام** للتأكد من تفعيل كل الخدمات.
