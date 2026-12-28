export type VideoPlatform = 'youtube' | 'tiktok';
export type ExtractionQuality =
  | 'full_video_multimodal'
  | 'full_transcript'
  | 'description_only'
  | 'metadata_only'
  | 'minimal';

export interface ExtractedVideoInfo {
  platform: VideoPlatform;
  canonicalUrl: string;
  videoId: string | null;
  title: string;
  author: string;
  description: string;
  transcript: string;
  thumbnailUrl: string | null;
  wordCount: number;
  quality: ExtractionQuality;
  mediaVideoUrl?: string | null;
  mediaAudioUrl?: string | null;
  mediaAudioIsOriginal?: boolean;
  mediaSizeBytes?: number | null;
}

const TIKTOK_MEDIA_HOST_SUFFIXES = [
  '.tiktokcdn.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-eu.com',
  '.tiktokcdn-in.com',
  '.tiktokcdn-ap.com',
  '.tiktokv.com',
  '.tiktokv.us',
  '.byteoversea.com',
  '.ibytedtos.com',
  '.tikwm.com',
];

export function isAllowedTikTokMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.port !== '') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost') return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
    if (host === 'www.tikwm.com' || host === 'tikwm.com') return true;
    return TIKTOK_MEDIA_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
]);

const MAX_TRANSCRIPT_CHARS = 12_000;
const MAX_DESC_CHARS = 3_000;

export function detectVideoPlatform(rawUrl: string): VideoPlatform | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.port !== '') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (YOUTUBE_HOSTS.has(host)) return 'youtube';
    if (TIKTOK_HOSTS.has(host)) return 'tiktok';
    return null;
  } catch {
    return null;
  }
}

function isAllowedCaptionUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.port !== '') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host.endsWith('.googlevideo.com')
    );
  } catch {
    return false;
  }
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.port !== '') return null;
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return null;

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }

    const vParam = parsed.searchParams.get('v') ?? '';
    if (/^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;

    const match = parsed.pathname.match(
      /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/,
    );
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : '';
    })
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff
        ? String.fromCodePoint(n)
        : '';
    });
}

export function parseTranscriptXml(xml: string): string {
  if (!xml) return '';
  // Reject non-transcript HTML / error / JSON payloads
  const looksLikeTranscriptXml =
    /<(?:transcript|timedtext)\b/i.test(xml) || /<(?:text|s)\b[^>]*>/i.test(xml);
  if (!looksLikeTranscriptXml) return '';

  const textChunks: string[] = [];
  const tagRe = /<(?:text|s)\b[^>]*>([\s\S]*?)<\/(?:text|s)>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(xml)) !== null) {
    const inner = match[1].replace(/<[^>]+>/g, ' ').trim();
    if (inner) textChunks.push(inner);
  }
  const source =
    textChunks.length > 0
      ? textChunks.join(' ')
      : xml
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(source).replace(/\s+/g, ' ').trim();
}

const PLACEHOLDER_RULE_RE =
  /(presented in the video|outlined by the presenter|instructed in the tutorial|shown in the video|shown by the presenter|according to the video|as explained in the video|follow the video to|method shown|criteria presented|signals outlined|اتبع الفيديو|كما في الشرح|حسب الفيديو|الطريقة الموضحة في الفيديو|المعروض في الفيديو)/i;

export function detectPlaceholderRules(rules: string): boolean {
  const clean = rules.trim();
  if (clean.length < 80) return true;
  return PLACEHOLDER_RULE_RE.test(clean);
}

function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

async function extractYouTube(rawUrl: string): Promise<ExtractedVideoInfo> {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    throw new Error('Could not parse a valid 11-character YouTube video ID.');
  }
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

  let title = '';
  let author = '';
  let description = '';
  let transcript = '';
  let thumbnailUrl: string | null = null;

  // 1. Official YouTube oEmbed (title, author, thumbnail)
  try {
    const oeRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(8_000), cache: 'no-store' },
    );
    if (oeRes.ok) {
      const oe = (await oeRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      title = oe.title?.trim() ?? '';
      author = oe.author_name?.trim() ?? '';
      thumbnailUrl = oe.thumbnail_url ?? null;
    }
  } catch {
    // Continue to player API fallback
  }

  // 2. Public YouTube player metadata & caption tracks (ANDROID -> IOS client fallback)
  const playerClients = [
    { clientName: 'ANDROID', clientVersion: '20.10.38' },
    { clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2' },
  ];
  for (const client of playerClients) {
    if (transcript.length >= 120) break;
    try {
      const playerRes = await fetch(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId,
            context: { client },
          }),
          signal: AbortSignal.timeout(10_000),
          cache: 'no-store',
        },
      );

      if (!playerRes.ok) continue;
      const pJson = (await playerRes.json()) as {
        videoDetails?: {
          title?: string;
          author?: string;
          shortDescription?: string;
        };
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: Array<{
              baseUrl?: string;
              languageCode?: string;
            }>;
          };
        };
      };

      const vd = pJson.videoDetails;
      if (vd?.title && !title) title = vd.title.trim();
      if (vd?.author && !author) author = vd.author.trim();
      if (vd?.shortDescription && !description) {
        description = vd.shortDescription.trim().slice(0, MAX_DESC_CHARS);
      }

      const tracks =
        pJson.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      if (tracks.length > 0) {
        // Order candidate tracks: ar -> en -> remaining
        const ordered = [
          ...tracks.filter((t) => t.languageCode?.startsWith('ar')),
          ...tracks.filter((t) => t.languageCode?.startsWith('en')),
          ...tracks.filter(
            (t) =>
              !t.languageCode?.startsWith('ar') &&
              !t.languageCode?.startsWith('en'),
          ),
        ];
        const tried = new Set<string>();
        for (const track of ordered) {
          if (!track.baseUrl || tried.has(track.baseUrl)) continue;
          tried.add(track.baseUrl);
          if (!isAllowedCaptionUrl(track.baseUrl)) continue;
          try {
            const capRes = await fetch(track.baseUrl, {
              redirect: 'error',
              signal: AbortSignal.timeout(8_000),
              cache: 'no-store',
            });
            if (!capRes.ok) continue;
            const rawXml = await capRes.text();
            const parsedTr = parseTranscriptXml(rawXml).slice(
              0,
              MAX_TRANSCRIPT_CHARS,
            );
            if (parsedTr.length > transcript.length) {
              transcript = parsedTr;
            }
            if (transcript.length >= 120) break;
          } catch {
            // Try next caption track
          }
        }
      }
    } catch {
      // Try next client or gracefully return oEmbed metadata
    }
  }

  const combined = `${title} ${description} ${transcript}`.trim();
  const quality: ExtractionQuality =
    transcript.length >= 120
      ? 'full_transcript'
      : description.length >= 80
        ? 'description_only'
        : title.length >= 5
          ? 'metadata_only'
          : 'minimal';

  return {
    platform: 'youtube',
    canonicalUrl,
    videoId,
    title,
    author,
    description,
    transcript,
    thumbnailUrl,
    wordCount: countWords(combined),
    quality,
  };
}

async function resolveTikTokShortUrl(startUrl: string): Promise<string> {
  let current = startUrl;
  for (let hop = 0; hop < 3; hop++) {
    const parsed = new URL(current);
    if (parsed.protocol !== 'https:' || parsed.port !== '') break;
    if (!TIKTOK_HOSTS.has(parsed.hostname.toLowerCase())) break;
    const res = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    });
    const loc = res.headers.get('location');
    if (!loc || res.status < 300 || res.status >= 400) {
      break;
    }
    const nextUrl = new URL(loc, current).toString();
    if (detectVideoPlatform(nextUrl) !== 'tiktok') {
      break;
    }
    current = nextUrl;
    if (/\/@[^/]+\/(?:video|photo)\/\d+/.test(current)) {
      break;
    }
  }
  return current.split('?')[0];
}

async function extractTikTok(rawUrl: string): Promise<ExtractedVideoInfo> {
  let canonicalUrl = rawUrl.trim();
  const parsed = new URL(canonicalUrl);
  const host = parsed.hostname.toLowerCase();

  // Manually follow short links (vt.tiktok.com / vm.tiktok.com) strictly within TikTok HTTPS hosts
  if (host === 'vt.tiktok.com' || host === 'vm.tiktok.com') {
    try {
      const resolved = await resolveTikTokShortUrl(canonicalUrl);
      if (detectVideoPlatform(resolved) === 'tiktok') {
        canonicalUrl = resolved;
      }
    } catch {
      // Fall back to original URL
    }
  } else {
    canonicalUrl = `${parsed.origin}${parsed.pathname}`;
  }

  const idMatch = canonicalUrl.match(/\/@([^/]+)\/(?:video|photo)\/(\d+)/);
  let author = idMatch ? `@${idMatch[1]}` : '';
  let videoId = idMatch ? idMatch[2] : null;
  let title = '';
  let thumbnailUrl: string | null = null;
  let mediaVideoUrl: string | null = null;
  let mediaAudioUrl: string | null = null;
  let mediaAudioIsOriginal = false;
  let mediaSizeBytes: number | null = null;

  // Official TikTok oEmbed API
  try {
    const oeRes = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
      { signal: AbortSignal.timeout(8_000), cache: 'no-store' },
    );
    if (oeRes.ok) {
      const oe = (await oeRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        html?: string;
      };
      title = oe.title?.trim() ?? '';
      if (oe.author_name?.trim()) author = oe.author_name.trim();
      thumbnailUrl = oe.thumbnail_url ?? null;

      if (!title && oe.html) {
        const cleanedHtml = decodeHtmlEntities(
          oe.html
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<[^>]+>/g, ' '),
        )
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanedHtml.length >= 12 && !cleanedHtml.startsWith('Embed')) {
          title = cleanedHtml.slice(0, MAX_DESC_CHARS);
        }
      }
    }
  } catch {
    // Continue to public TikWM media fallback
  }

  // Public TikWM metadata & direct media lookup (enables automatic Whisper transcription)
  try {
    const lookupUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(canonicalUrl)}`;
    const twRes = await fetch(lookupUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    if (twRes.ok) {
      const tw = (await twRes.json()) as {
        code?: number;
        data?: {
          id?: string;
          title?: string;
          cover?: string;
          size?: number;
          play?: string;
          music?: string;
          author?: { unique_id?: string };
          music_info?: { original?: boolean };
        };
      };
      const d = tw.code === 0 ? tw.data : undefined;
      if (d) {
        if (!title && d.title?.trim()) title = d.title.trim().slice(0, MAX_DESC_CHARS);
        if (!author && d.author?.unique_id?.trim()) author = `@${d.author.unique_id.trim()}`;
        if (!videoId && d.id) videoId = String(d.id);
        if (!thumbnailUrl && d.cover) thumbnailUrl = d.cover;
        if (typeof d.play === 'string' && isAllowedTikTokMediaUrl(d.play)) {
          mediaVideoUrl = d.play;
        }
        if (typeof d.music === 'string' && isAllowedTikTokMediaUrl(d.music)) {
          mediaAudioUrl = d.music;
        }
        mediaAudioIsOriginal = Boolean(d.music_info?.original);
        mediaSizeBytes =
          typeof d.size === 'number' && Number.isFinite(d.size) && d.size > 0
            ? d.size
            : null;
      }
    }
  } catch {
    // Keep oEmbed-only fallback
  }

  const combined = `${title} ${author}`.trim();
  const quality: ExtractionQuality =
    title.length >= 80
      ? 'description_only'
      : title.length >= 5
        ? 'metadata_only'
        : 'minimal';

  return {
    platform: 'tiktok',
    canonicalUrl,
    videoId,
    title,
    author,
    description: title,
    transcript: '',
    thumbnailUrl,
    wordCount: countWords(combined),
    quality,
    mediaVideoUrl,
    mediaAudioUrl,
    mediaAudioIsOriginal,
    mediaSizeBytes,
  };
}

export async function extractVideoContent(
  rawUrl: string,
): Promise<ExtractedVideoInfo> {
  const platform = detectVideoPlatform(rawUrl);
  if (!platform) {
    throw new Error('Only HTTPS YouTube and TikTok URLs are supported.');
  }
  return platform === 'youtube'
    ? extractYouTube(rawUrl)
    : extractTikTok(rawUrl);
}
