/**
 * Sakura Translator - Background Service Worker
 * Handles translation API calls to avoid CORS issues in content scripts.
 * Prefers AI translation through a locally configured OpenAI-compatible chat completions endpoint
 * (ai-config.local.js or popup settings), then falls back to Google Translate with extended
 * dictionary parameters, then MyMemory.
 * Supports configurable source and target languages.
 * Also intercepts PDF URLs and redirects to the built-in PDF viewer.
 */

// ─── PDF Interception (Manifest V3 compatible) ───
// When Chrome navigates to a URL ending in .pdf, redirect to our custom
// pdf.js viewer which renders the PDF with real DOM text layers, enabling
// the content script's hover/selection translation.
//
// Uses webNavigation.onBeforeNavigate + tabs.update because Manifest V3
// does not support webRequest blocking (webRequestBlocking permission).
// This approach detects PDF navigations and redirects the tab.

const PDF_VIEWER_URL = chrome.runtime.getURL('pdf-viewer.html');

// Track tabs that we've already redirected to avoid infinite loops
const redirectedTabs = new Set();

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  // Only intercept main frame navigations (not subresources, not iframes)
  if (details.frameId !== 0) return;

  // Check if PDF viewer is enabled in settings
  const settings = await getSettings();
  if (settings.pdfViewerEnabled === false) return;

  const url = details.url;

  // Skip already-redirected URLs (our own viewer)
  if (url.startsWith(PDF_VIEWER_URL)) return;

  // Skip chrome:// and extension:// URLs
  if (url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;

  // Intercept URLs that end with .pdf (common pattern)
  // Also catch URLs with .pdf?query or .pdf#hash
  const urlWithoutHash = url.split('#')[0].split('?')[0];
  if (urlWithoutHash.toLowerCase().endsWith('.pdf')) {
    // Avoid redirecting the same tab twice
    const tabKey = `${details.tabId}:${url}`;
    if (redirectedTabs.has(tabKey)) {
      redirectedTabs.delete(tabKey);
      return;
    }

    const viewerUrl = `${PDF_VIEWER_URL}?file=${encodeURIComponent(url)}&name=${encodeURIComponent(extractFileName(url))}`;

    // Mark this tab as redirected to prevent loops
    redirectedTabs.add(`${details.tabId}:${viewerUrl}`);

    // Redirect the tab to our viewer
    chrome.tabs.update(details.tabId, { url: viewerUrl });

    // Clean up the tracking entry after a delay
    setTimeout(() => {
      redirectedTabs.delete(`${details.tabId}:${viewerUrl}`);
      redirectedTabs.delete(tabKey);
    }, 5000);
  }
});

/**
 * Extract a readable filename from a URL for display in the PDF viewer toolbar.
 */
function extractFileName(url) {
  try {
    const urlObj = new URL(url);
    const path = urlObj.pathname;
    const parts = path.split('/');
    const lastPart = parts[parts.length - 1];
    if (lastPart && lastPart.toLowerCase().endsWith('.pdf')) {
      return decodeURIComponent(lastPart);
    }
    // Fallback: use hostname
    return urlObj.hostname || 'PDF Document';
  } catch (e) {
    return 'PDF Document';
  }
}

// ─── Local AI Config (optional, gitignored) ───
// ai-config.local.js can define self.SAKURA_AI_CONFIG = { apiKey, baseUrl, model }.
// Keeps credentials out of git; popup settings / storage can override it at runtime.
let LOCAL_AI_CONFIG = {};
try {
  if (typeof importScripts === 'function') {
    importScripts('ai-config.local.js');
    if (typeof self !== 'undefined' && self.SAKURA_AI_CONFIG) {
      LOCAL_AI_CONFIG = self.SAKURA_AI_CONFIG;
    }
  }
} catch (e) {
  // Optional local config file is absent — fall back to stored settings.
}

// ─── API Endpoints ───
const GOOGLE_TRANSLATE_API = 'https://translate.googleapis.com/translate_a/single';
const MYMEMORY_API = 'https://api.mymemory.translated.net/get';

// ─── Supported Languages ───
const SUPPORTED_LANGUAGES = {
  'en': 'English',
  'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
  'ja': 'Japanese',
  'ko': 'Korean',
  'fr': 'French',
  'de': 'German',
  'es': 'Spanish',
  'pt': 'Portuguese',
  'ru': 'Russian',
  'ar': 'Arabic',
  'hi': 'Hindi',
  'it': 'Italian',
  'nl': 'Dutch',
  'th': 'Thai',
  'vi': 'Vietnamese',
  'id': 'Indonesian',
  'ms': 'Malay',
  'tr': 'Turkish',
  'pl': 'Polish',
  'uk': 'Ukrainian',
  'sv': 'Swedish',
  'da': 'Danish',
  'fi': 'Finnish',
  'no': 'Norwegian',
  'el': 'Greek',
  'cs': 'Czech',
  'ro': 'Romanian',
  'hu': 'Hungarian',
  'he': 'Hebrew'
};

// ─── Settings ───
const DEFAULT_SETTINGS = {
  selectionMode: 'hover',
  hoverWordKey: 'ctrl',
  hoverSentenceKey: 'alt',
  manualKey: 'ctrl',
  sourceLang: 'auto',
  targetLang: 'zh-CN',
  pdfViewerEnabled: true,
  aiEnabled: true,
  aiBaseUrl: '',
  aiModel: ''
};

function pickSetting(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

async function getSettings() {
  const syncSettings = await new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
      resolve(items);
    });
  });
  const localSettings = await new Promise((resolve) => {
    chrome.storage.local.get({ aiApiKey: '' }, (items) => {
      resolve(items);
    });
  });
  return {
    ...syncSettings,
    aiBaseUrl: pickSetting(syncSettings.aiBaseUrl, LOCAL_AI_CONFIG.baseUrl || ''),
    aiModel: pickSetting(syncSettings.aiModel, LOCAL_AI_CONFIG.model || ''),
    aiApiKey: pickSetting(localSettings.aiApiKey, LOCAL_AI_CONFIG.apiKey || '')
  };
}

// ─── Message Handler ───
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'translate') {
    handleTranslation(request)
      .then(sendResponse)
      .catch(err => sendResponse({ error: err.message }));
    return true; // Keep message channel open for async response
  }
  if (request.action === 'getSettings') {
    getSettings().then(sendResponse);
    return true;
  }
  if (request.action === 'getSupportedLanguages') {
    sendResponse(SUPPORTED_LANGUAGES);
    return false;
  }
});

/**
 * Route translation request based on type and language.
 * Uses sourceLang/targetLang from settings to determine translation direction.
 */
async function handleTranslation({ text, type, lang }) {
  const settings = await getSettings();
  const { sourceLang, targetLang } = settings;

  if (type === 'word') {
    return await translateWord(text, lang, sourceLang, targetLang, settings);
  } else {
    return await translateSentence(text, lang, sourceLang, targetLang, settings);
  }
}

/**
 * Determine the Google Translate language codes for source/target based on
 * the detected language and user's configured languages.
 *
 * When sourceLang is 'auto':
 *   - Google Translate auto-detects the source language
 *   - If detected language matches targetLang, we swap direction
 *     (e.g. user set target=zh-CN but typed Chinese → translate to English/auto)
 *
 * When sourceLang is a specific language:
 *   - If detected language matches sourceLang → translate to targetLang
 *   - If detected language matches targetLang → translate to sourceLang
 *   - Otherwise → translate from auto-detect to targetLang
 */
function resolveTranslationDirection(detectedLang, sourceLang, targetLang) {
  // ─── Auto-detect mode ───
  if (sourceLang === 'auto') {
    const isTargetChinese = targetLang.startsWith('zh');

    // Only swap when detected language ACTUALLY matches target language
    // (avoid translating Chinese→Chinese or English→English)
    if (detectedLang === 'zh' && isTargetChinese) {
      // Chinese text detected but target is also Chinese → translate to English
      return { from: 'auto', to: 'en' };
    } else if (detectedLang === 'en' && targetLang === 'en') {
      // English text detected but target is also English → translate to Chinese
      return { from: 'auto', to: 'zh-CN' };
    } else {
      // Normal: auto-detect source, translate to target
      // This covers: ja→zh-CN, ko→zh-CN, en→zh-CN, etc.
      return { from: 'auto', to: targetLang };
    }
  }

  // ─── Manual source language mode ───
  // Normalize: map detector's 'zh' to match 'zh-CN' or 'zh-TW'
  const isSourceChinese = sourceLang.startsWith('zh');
  const isTargetChinese = targetLang.startsWith('zh');

  // Check if detected language matches source or target
  const detectedMatchesSource =
    (detectedLang === 'zh' && isSourceChinese) ||
    (detectedLang === 'en' && sourceLang === 'en') ||
    (detectedLang === 'ja' && sourceLang === 'ja') ||
    (detectedLang === 'ko' && sourceLang === 'ko');

  const detectedMatchesTarget =
    (detectedLang === 'zh' && isTargetChinese) ||
    (detectedLang === 'en' && targetLang === 'en') ||
    (detectedLang === 'ja' && targetLang === 'ja') ||
    (detectedLang === 'ko' && targetLang === 'ko');

  if (detectedMatchesSource) {
    // Text is in source language → translate to target
    return { from: sourceLang, to: targetLang };
  } else if (detectedMatchesTarget) {
    // Text is in target language → translate to source (reverse direction)
    return { from: targetLang, to: sourceLang };
  } else {
    // Neither matches → let Google auto-detect, translate to target
    return { from: 'auto', to: targetLang };
  }
}

// ─── AI Translation (OpenAI-compatible chat completions endpoint) ───
const AI_SYSTEM_PROMPT = 'You are a professional translation and dictionary engine embedded in a browser extension. You always reply with a single valid JSON object and nothing else: no markdown fences, no commentary, no extra text.';

function buildAiChatUrl(baseUrl) {
  const base = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  if (!base) return '';
  if (/\/chat\/completions$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

function aiLanguageName(lang) {
  const normalized = mapToGoogleLang(lang);
  if (!normalized || normalized === 'auto') return 'auto-detected language';
  return SUPPORTED_LANGUAGES[normalized] || normalized;
}

function buildAiMessages(text, type, fromLang, toLang) {
  const fromName = aiLanguageName(fromLang);
  const toName = aiLanguageName(toLang);

  if (type === 'word') {
    const user = [
      `Translate the following word/text from ${fromName} to ${toName}.`,
      `Source text: ${JSON.stringify(text)}`,
      '',
      'Return one JSON object with exactly this structure:',
      '{',
      '  "translation": "the most common concise translation in the target language",',
      '  "phonetic": "IPA pronunciation of the source text when it is a single English word (e.g. /həˈloʊ/), otherwise empty string",',
      '  "meanings": [{ "partOfSpeech": "noun", "definitions": [{ "definition": "target-language translation sense" }] }],',
      '  "definitions": [{ "partOfSpeech": "noun", "definitions": [{ "definition": "definition written in the source language", "example": "example sentence in the source language" }] }],',
      '  "examples": ["short natural example sentence in the source language"]',
      '}',
      'Rules:',
      '- partOfSpeech must be a lowercase English label such as noun, verb, adjective, adverb, pronoun, preposition, conjunction, interjection, determiner, numeral, particle, phrase, idiom, abbreviation, prefix, suffix.',
      '- meanings: translations in the TARGET language grouped by part of speech (at most 3 groups, 5 senses each).',
      '- definitions: explanations in the SOURCE language grouped by part of speech (at most 2 groups, 2 definitions each); omit "example" when unavailable.',
      '- examples: at most 3 sentences.',
      '- Omit optional arrays when not applicable; never leave translation empty.'
    ].join('\n');
    return [
      { role: 'system', content: AI_SYSTEM_PROMPT },
      { role: 'user', content: user }
    ];
  }

  const user = [
    `Translate the following text from ${fromName} to ${toName}.`,
    'Preserve meaning, tone, and line breaks. Do not add explanations or notes.',
    `Source text: ${JSON.stringify(text)}`,
    'Return one JSON object with exactly this structure:',
    '{ "translation": "the complete translation in the target language" }'
  ].join('\n');
  return [
    { role: 'system', content: AI_SYSTEM_PROMPT },
    { role: 'user', content: user }
  ];
}

function extractAiMessageContent(data) {
  const message = data && data.choices && data.choices[0] && data.choices[0].message;
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map(part => typeof part === 'string' ? part : (part && typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

function parseAiJsonContent(content) {
  if (typeof content !== 'string') return null;
  let raw = content.trim();
  if (!raw) return null;
  const fenceMatch = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) raw = fenceMatch[1].trim();
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (e2) {
      return null;
    }
  }
}

function normalizeAiMeaningGroups(groups, maxGroups, maxDefs, includeExample) {
  if (!Array.isArray(groups)) return [];
  const out = [];
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue;
    const partOfSpeech = typeof group.partOfSpeech === 'string' ? group.partOfSpeech.trim() : '';
    if (!partOfSpeech) continue;
    const definitions = [];
    if (Array.isArray(group.definitions)) {
      for (const item of group.definitions) {
        if (typeof item === 'string') {
          const def = item.trim();
          if (def) definitions.push({ definition: def });
        } else if (item && typeof item === 'object' && typeof item.definition === 'string') {
          const def = item.definition.trim();
          if (!def) continue;
          const entry = { definition: def };
          if (includeExample && typeof item.example === 'string' && item.example.trim()) {
            entry.example = item.example.trim();
          }
          definitions.push(entry);
        }
        if (definitions.length >= maxDefs) break;
      }
    }
    if (definitions.length > 0) {
      out.push({ partOfSpeech, definitions });
      if (out.length >= maxGroups) break;
    }
  }
  return out;
}

function normalizeAiWordResult(parsed, detectedLang) {
  if (!parsed || typeof parsed !== 'object') return null;
  const translation = typeof parsed.translation === 'string' ? parsed.translation.trim() : '';
  if (!translation) return null;

  let phonetic = typeof parsed.phonetic === 'string' ? parsed.phonetic.trim() : '';
  if (phonetic && detectedLang === 'en') {
    const stripped = phonetic.replace(/^\/+|\/+$/g, '').trim();
    phonetic = stripped ? `/${stripped}/` : '';
  }

  const examples = [];
  if (Array.isArray(parsed.examples)) {
    for (const ex of parsed.examples) {
      if (typeof ex !== 'string') continue;
      const clean = ex.trim();
      if (clean && !examples.includes(clean)) examples.push(clean);
      if (examples.length >= 3) break;
    }
  }

  return {
    translation,
    phonetic,
    meanings: normalizeAiMeaningGroups(parsed.meanings, 3, 5, false),
    definitions: normalizeAiMeaningGroups(parsed.definitions, 2, 3, true),
    examples
  };
}

function normalizeAiSentenceResult(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const translation = typeof parsed.translation === 'string' ? parsed.translation.trim() : '';
  return translation ? { translation } : null;
}

async function fetchAiTranslation(text, type, fromLang, toLang, detectedLang, settings) {
  if (!settings || settings.aiEnabled === false) return null;

  const chatUrl = buildAiChatUrl(settings.aiBaseUrl);
  const model = typeof settings.aiModel === 'string' ? settings.aiModel.trim() : '';
  if (!chatUrl || !model) return null;

  const apiKey = typeof settings.aiApiKey === 'string' ? settings.aiApiKey.trim() : '';
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  try {
    const response = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: buildAiMessages(text, type, fromLang, toLang),
        temperature: 0.2,
        max_tokens: 2048,
        reasoning_effort: 'none',
        stream: false
      }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`AI translation HTTP ${response.status}`);
    const data = await response.json();
    const parsed = parseAiJsonContent(extractAiMessageContent(data));
    const normalized = type === 'word'
      ? normalizeAiWordResult(parsed, detectedLang)
      : normalizeAiSentenceResult(parsed);
    if (!normalized) throw new Error('AI translation returned an invalid response');
    return { ...normalized, model };
  } catch (e) {
    console.warn('[Sakura] AI translation error:', e.message);
    return null;
  }
}

// ─── Word Translation (Dictionary-level) ───
async function translateWord(word, detectedLang, sourceLang, targetLang, settings) {
  const direction = resolveTranslationDirection(detectedLang, sourceLang, targetLang);

  const result = {
    type: 'word',
    original: word,
    translation: '',
    phonetic: '',
    phonetics: [],
    meanings: [],
    definitions: [],
    examples: [],
    lang: detectedLang,
    engine: 'google'
  };

  const aiResult = await fetchAiTranslation(word, 'word', direction.from, direction.to, detectedLang, settings);
  if (aiResult) {
    result.translation = aiResult.translation;
    result.phonetic = aiResult.phonetic || '';
    result.meanings = aiResult.meanings || [];
    result.definitions = aiResult.definitions || [];
    result.examples = aiResult.examples || [];
    result.engine = 'ai';
    result.model = aiResult.model;
    return result;
  }

  const googleResult = await fetchGoogleExtended(word, direction.from, direction.to);
  if (googleResult) {
    result.translation = googleResult.translation || '';
    if (googleResult.srcRomanization) {
      result.phonetic = detectedLang === 'en'
        ? '/' + googleResult.srcRomanization + '/'
        : googleResult.srcRomanization;
    }
    if (googleResult.dictionary && googleResult.dictionary.length > 0) {
      result.meanings = googleResult.dictionary;
    }
    if (googleResult.definitions && googleResult.definitions.length > 0) {
      result.definitions = googleResult.definitions;
    }
    if (googleResult.examples && googleResult.examples.length > 0) {
      result.examples = googleResult.examples;
    }
  } else {
    const fallback = await fetchMyMemory(word, direction.from, direction.to);
    if (fallback) {
      result.translation = fallback;
      result.engine = 'mymemory';
    }
  }

  return result;
}

// ─── Sentence Translation ───
async function translateSentence(text, detectedLang, sourceLang, targetLang, settings) {
  const direction = resolveTranslationDirection(detectedLang, sourceLang, targetLang);

  const aiResult = await fetchAiTranslation(text, 'sentence', direction.from, direction.to, detectedLang, settings);
  if (aiResult) {
    return {
      type: 'sentence',
      original: text,
      translation: aiResult.translation,
      lang: detectedLang,
      engine: 'ai',
      model: aiResult.model
    };
  }

  const googleResult = await fetchGoogleExtended(text, direction.from, direction.to, ['t']);

  let translation = googleResult && googleResult.translation;
  let engine = 'google';
  if (!translation) {
    translation = await fetchMyMemory(text, direction.from, direction.to);
    if (translation) engine = 'mymemory';
  }

  return {
    type: 'sentence',
    original: text,
    translation: translation || 'Translation failed.',
    lang: detectedLang,
    engine
  };
}

// ─── API: Google Translate Extended (Free endpoint) ───
// Uses configurable dt parameters:
//   dt=t  → translation
//   dt=bd → dictionary (part of speech + alternative translations)
//   dt=rm → romanization/pinyin
//   dt=md → definitions
//   dt=ex → examples
async function fetchGoogleExtended(text, fromLang, toLang, dtParams = ['t', 'bd', 'rm', 'md', 'ex']) {
  const googleFrom = mapToGoogleLang(fromLang);
  const googleTo = mapToGoogleLang(toLang);

  const url = new URL(GOOGLE_TRANSLATE_API);
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', googleFrom);
  url.searchParams.set('tl', googleTo);
  url.searchParams.set('q', text);
  for (const dt of dtParams) {
    url.searchParams.append('dt', dt);
  }

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error(`Google Translate HTTP ${response.status}`);
    const data = await response.json();

    return parseGoogleExtendedResponse(data);
  } catch (e) {
    console.warn('[Sakura] Google Translate API error:', e.message);
    return null;
  }
}

/**
 * Parse the extended Google Translate response.
 * The response is an array with different indices for different dt params.
 *
 * data[0] = translation segments: [[translatedText, originalText, ...], ...]
 *           Last sub-array often contains romanization: [null, null, tgtRoman, srcRoman]
 * data[1] = dictionary (dt=bd): [[partOfSpeech, [translations], [[word, [reverseTranslations], null, score], ...]], ...]
 * Other indices vary: source language, definitions (dt=md), synonyms (dt=ss), examples (dt=ex)
 */
function parseGoogleExtendedResponse(data) {
  if (!data) return null;

  const result = {
    translation: '',
    srcRomanization: '',
    tgtRomanization: '',
    dictionary: [],
    definitions: [],
    examples: []
  };

  // ─── Translation (data[0]) ───
  if (data[0] && Array.isArray(data[0])) {
    const translationParts = [];
    for (const segment of data[0]) {
      if (!Array.isArray(segment)) continue;
      // Translation segments: [translatedText, originalText, ...]
      // Use strict type check — segment[0] can be "" (empty string) which is falsy
      // but still a valid translation part (e.g. for whitespace/punctuation segments)
      if (typeof segment[0] === 'string') {
        translationParts.push(segment[0]);
      }
      // Romanization is in a segment like [null, null, tgtRoman, srcRoman]
      // segment[2] = target language romanization (e.g. pinyin for Chinese translation)
      // segment[3] = source language romanization (e.g. rough pronunciation of English word)
      if (segment[0] === null && segment.length >= 4) {
        if (segment[2]) result.tgtRomanization = segment[2];
        if (segment[3]) result.srcRomanization = segment[3];
      }
    }
    result.translation = translationParts.join('');
  }

  // ─── Dictionary (data[1] when dt=bd) ───
  if (data[1] && Array.isArray(data[1])) {
    for (const entry of data[1]) {
      if (!Array.isArray(entry) || !entry[0]) continue;
      const partOfSpeech = entry[0]; // e.g. "interjection", "noun", "verb"
      const detailedEntries = entry[2]; // [[word, [reverseTranslations], null, score], ...]

      const definitions = [];
      if (Array.isArray(detailedEntries)) {
        for (const detail of detailedEntries) {
          if (!Array.isArray(detail)) continue;
          const word = detail[0];
          definitions.push({
            definition: word,
          });
        }
      }

      if (definitions.length > 0) {
        result.dictionary.push({
          partOfSpeech,
          definitions: definitions.slice(0, 5) // Limit to 5 per part of speech
        });
      }
    }
  }

  // ─── Definitions (dt=md) — scan all indices ───
  // md blocks look like: [[partOfSpeech, [[definition, oxfordId, example, ...], ...], baseWord, flag], ...]
  // Note: d[0] = definition text, d[1] = Oxford dictionary ID (e.g. "m_en_gbus1084190.008"), d[2] = example sentence
  for (let i = 2; i < data.length; i++) {
    if (Array.isArray(data[i]) && data[i].length > 0 && Array.isArray(data[i][0])) {
      const block = data[i];
      for (const group of block) {
        if (!Array.isArray(group) || typeof group[0] !== 'string') continue;
        const pos = group[0];
        const defs = group[1];
        if (!Array.isArray(defs)) continue;
        // Check if this looks like a definitions block (array of arrays with strings)
        const isDefBlock = defs.every(d => Array.isArray(d) && typeof d[0] === 'string');
        if (!isDefBlock) continue;

        const defItems = [];
        for (const d of defs) {
          defItems.push({
            definition: d[0],
            // d[1] is the Oxford dictionary ID (skip it), d[2] is the example sentence
            example: (typeof d[2] === 'string' && d[2].length > 0) ? d[2] : undefined
          });
        }
        if (defItems.length > 0) {
          result.definitions.push({
            partOfSpeech: pos,
            definitions: defItems.slice(0, 3)
          });
        }
      }
    }
  }

  // ─── Examples (dt=ex) — scan for example blocks ───
  for (let i = 2; i < data.length; i++) {
    if (Array.isArray(data[i]) && data[i].length > 0) {
      const block = data[i];
      // Example blocks look like: [[[exampleHtml, null, null, ...], ...]]
      if (Array.isArray(block[0]) && Array.isArray(block[0][0])) {
        const exBlock = block[0];
        for (const ex of exBlock) {
          if (Array.isArray(ex) && typeof ex[0] === 'string') {
            // Strip HTML tags from examples
            const cleanExample = ex[0].replace(/<[^>]+>/g, '');
            result.examples.push(cleanExample);
          }
        }
      }
    }
  }

  return result;
}

/**
 * Map language codes to Google Translate language codes.
 * Most codes are already Google-compatible (e.g. 'en', 'ja', 'zh-CN').
 * This handles edge cases from the detector ('zh', 'mixed').
 */
function mapToGoogleLang(lang) {
  const map = {
    'zh': 'zh-CN',
    'mixed': 'auto',
    'auto': 'auto'
  };
  return map[lang] || lang;
}

/**
 * Fallback translation via MyMemory (free, no API key).
 * Used when the Google Translate endpoint is blocked/rate-limited.
 * Returns the translated text, or null on failure.
 */
async function fetchMyMemory(text, fromLang, toLang) {
  const src = mapToMyMemoryLang(fromLang);
  const tgt = mapToMyMemoryLang(toLang);

  const url = new URL(MYMEMORY_API);
  url.searchParams.set('q', text);
  url.searchParams.set('langpair', `${src}|${tgt}`);

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data && data.responseStatus === 200 && data.responseData && data.responseData.translatedText) {
      return data.responseData.translatedText;
    }
    return null;
  } catch (e) {
    console.warn('[Sakura] MyMemory API error:', e.message);
    return null;
  }
}

/**
 * Map internal language codes to MyMemory codes.
 * MyMemory uses 'autodetect' for auto source and 'zh-CN' for Chinese.
 */
function mapToMyMemoryLang(lang) {
  const map = {
    'zh': 'zh-CN',
    'mixed': 'autodetect',
    'auto': 'autodetect'
  };
  return map[lang] || lang;
}
