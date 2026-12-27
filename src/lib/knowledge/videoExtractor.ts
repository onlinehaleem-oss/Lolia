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
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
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

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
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
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : '';
    });
}

export function parseTranscriptXml(xml: string): string {
  if (!xml) return '';
  const stripped = xml.replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

const PLACEHOLDER_RULE_RE =
  /(presented in the video|outlined by the presenter|instructed in the tutorial|shown in the video|shown by the presenter|according to the video|as explained in the video|follow the video to|method shown|criteria presented|signals outlined)/i;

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
        const preferred =
          tracks.find((t) => t.languageCode?.startsWith('ar')) ??
          tracks.find((t) => t.languageCode?.startsWith('en')) ??
          tracks[0];
        if (preferred?.baseUrl) {
          const capRes = await fetch(preferred.baseUrl, {
            signal: AbortSignal.timeout(8_000),
            cache: 'no-store',
          });
          if (capRes.ok) {
            const rawXml = await capRes.text();
            const parsedTr = parseTranscriptXml(rawXml).slice(
              0,
              MAX_TRANSCRIPT_CHARS,
            );
            if (parsedTr.length > transcript.length) {
              transcript = parsedTr;
            }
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

async function extractTikTok(rawUrl: string): Promise<ExtractedVideoInfo> {
  let canonicalUrl = rawUrl.trim();
  const parsed = new URL(canonicalUrl);
  const host = parsed.hostname.toLowerCase();

  // Follow short links (vt.tiktok.com / vm.tiktok.com) strictly within TikTok hosts
  if (host === 'vt.tiktok.com' || host === 'vm.tiktok.com') {
    try {
      const redir = await fetch(canonicalUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(8_000),
        cache: 'no-store',
      });
      const resolved = redir.url.split('?')[0];
      if (detectVideoPlatform(resolved) === 'tiktok') {
        canonicalUrl = resolved;
      }
    } catch {
      // Fall back to original URL
    }
  } else {
    canonicalUrl = `${parsed.origin}${parsed.pathname}`;
  }

  const idMatch = canonicalUrl.match(/\/@([^/]+)\/video\/(\d+)/);
  let author = idMatch ? `@${idMatch[1]}` : '';
  const videoId = idMatch ? idMatch[2] : null;
  let title = '';
  let thumbnailUrl: string | null = null;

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
          oe.html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' '),
        )
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanedHtml.length >= 12 && !cleanedHtml.startsWith('Embed')) {
          title = cleanedHtml.slice(0, MAX_DESC_CHARS);
        }
      }
    }
  } catch {
    // Minimal fallback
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
  };
}

export async function extractVideoContent(
  rawUrl: string,
): Promise<ExtractedVideoInfo> {
  const platform = detectVideoPlatform(rawUrl);
  if (!platform) {
    throw new Error('Only YouTube and TikTok URLs are supported.');
  }
  return platform === 'youtube'
    ? extractYouTube(rawUrl)
    : extractTikTok(rawUrl);
}
