/**
 * Unit tests for background.js logic — resolveTranslationDirection, mapToGoogleLang,
 * and parseGoogleExtendedResponse.
 *
 * Since background.js uses IIFE-style globals (no module.exports), we extract the
 * pure functions and test them directly.
 */
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── Extract pure functions from background.js ───

function resolveTranslationDirection(detectedLang, sourceLang, targetLang) {
  if (sourceLang === 'auto') {
    const isTargetChinese = targetLang.startsWith('zh');
    if (detectedLang === 'zh' && isTargetChinese) {
      return { from: 'auto', to: 'en' };
    } else if (detectedLang === 'en' && targetLang === 'en') {
      return { from: 'auto', to: 'zh-CN' };
    } else {
      return { from: 'auto', to: targetLang };
    }
  }

  const isSourceChinese = sourceLang.startsWith('zh');
  const isTargetChinese = targetLang.startsWith('zh');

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
    return { from: sourceLang, to: targetLang };
  } else if (detectedMatchesTarget) {
    return { from: targetLang, to: sourceLang };
  } else {
    return { from: 'auto', to: targetLang };
  }
}

function mapToGoogleLang(lang) {
  const map = { 'zh': 'zh-CN', 'mixed': 'auto', 'auto': 'auto' };
  return map[lang] || lang;
}

// ─── resolveTranslationDirection Tests ───

test.describe('resolveTranslationDirection', () => {
  test('auto+zh target: Chinese detected → swap to en (avoid same-language)', () => {
    expect(resolveTranslationDirection('zh', 'auto', 'zh-CN')).toEqual({ from: 'auto', to: 'en' });
  });

  test('auto+en target: English detected → swap to zh-CN (avoid same-language)', () => {
    expect(resolveTranslationDirection('en', 'auto', 'en')).toEqual({ from: 'auto', to: 'zh-CN' });
  });

  test('auto mode: normal passthrough', () => {
    expect(resolveTranslationDirection('en', 'auto', 'zh-CN')).toEqual({ from: 'auto', to: 'zh-CN' });
    expect(resolveTranslationDirection('mixed', 'auto', 'zh-CN')).toEqual({ from: 'auto', to: 'zh-CN' });
    expect(resolveTranslationDirection('en', 'auto', 'ja')).toEqual({ from: 'auto', to: 'ja' });
  });

  test('manual en→zh-CN: Chinese detected → swap direction', () => {
    expect(resolveTranslationDirection('zh', 'en', 'zh-CN')).toEqual({ from: 'zh-CN', to: 'en' });
  });

  test('manual en→zh-CN: English detected → direct translate', () => {
    expect(resolveTranslationDirection('en', 'en', 'zh-CN')).toEqual({ from: 'en', to: 'zh-CN' });
  });

  test('manual zh-CN→en: English detected → swap direction', () => {
    expect(resolveTranslationDirection('en', 'zh-CN', 'en')).toEqual({ from: 'en', to: 'zh-CN' });
  });

  test('manual zh-CN→en: Chinese detected → direct translate', () => {
    expect(resolveTranslationDirection('zh', 'zh-CN', 'en')).toEqual({ from: 'zh-CN', to: 'en' });
  });

  test('manual non-CJK: mixed/en/zh → auto-detect passthrough', () => {
    expect(resolveTranslationDirection('mixed', 'es', 'de')).toEqual({ from: 'auto', to: 'de' });
    expect(resolveTranslationDirection('en', 'es', 'de')).toEqual({ from: 'auto', to: 'de' });
    expect(resolveTranslationDirection('zh', 'es', 'de')).toEqual({ from: 'auto', to: 'de' });
  });

  test('manual fr→zh-TW: Chinese detected → target is Chinese variant', () => {
    expect(resolveTranslationDirection('zh', 'fr', 'zh-TW')).toEqual({ from: 'zh-TW', to: 'fr' });
  });

  test('manual en↔ko: direction swap works both ways', () => {
    expect(resolveTranslationDirection('en', 'en', 'ko')).toEqual({ from: 'en', to: 'ko' });
    expect(resolveTranslationDirection('en', 'ko', 'en')).toEqual({ from: 'en', to: 'ko' });
  });

  // ─── Japanese/Korean direction tests ───
  test('auto mode: Japanese detected with zh-CN target → translate to zh-CN (not English)', () => {
    expect(resolveTranslationDirection('ja', 'auto', 'zh-CN')).toEqual({ from: 'auto', to: 'zh-CN' });
  });

  test('auto mode: Korean detected with zh-CN target → translate to zh-CN', () => {
    expect(resolveTranslationDirection('ko', 'auto', 'zh-CN')).toEqual({ from: 'auto', to: 'zh-CN' });
  });

  test('manual ja→zh-CN: Japanese detected → direct translate', () => {
    expect(resolveTranslationDirection('ja', 'ja', 'zh-CN')).toEqual({ from: 'ja', to: 'zh-CN' });
  });

  test('manual ja→zh-CN: Chinese detected → swap direction', () => {
    expect(resolveTranslationDirection('zh', 'ja', 'zh-CN')).toEqual({ from: 'zh-CN', to: 'ja' });
  });

  test('manual ko→en: Korean detected → direct translate', () => {
    expect(resolveTranslationDirection('ko', 'ko', 'en')).toEqual({ from: 'ko', to: 'en' });
  });

  test('manual ko→en: English detected → swap direction', () => {
    expect(resolveTranslationDirection('en', 'ko', 'en')).toEqual({ from: 'en', to: 'ko' });
  });
});

// ─── mapToGoogleLang Tests ───

test.describe('mapToGoogleLang', () => {
  test('maps special codes: zh→zh-CN, mixed→auto, auto→auto', () => {
    expect(mapToGoogleLang('zh')).toBe('zh-CN');
    expect(mapToGoogleLang('mixed')).toBe('auto');
    expect(mapToGoogleLang('auto')).toBe('auto');
  });

  test('passes through other language codes unchanged', () => {
    expect(mapToGoogleLang('en')).toBe('en');
    expect(mapToGoogleLang('ja')).toBe('ja');
  });
});

test.describe('external translation dependencies', () => {
  test('does not depend on Free Dictionary API', () => {
    const backgroundSource = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    const manifestSource = fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8');

    expect(backgroundSource).not.toContain('api.dictionaryapi.dev');
    expect(backgroundSource).not.toContain('fetchDictionary');
    expect(manifestSource).not.toContain('api.dictionaryapi.dev');
  });

  test('sentence translation requests only dt=t from Google', () => {
    const backgroundSource = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    const sentenceBlock = backgroundSource.match(/async function translateSentence[\s\S]*?\n}/)[0];

    expect(sentenceBlock).toContain("['t']");
    expect(sentenceBlock).not.toContain("'bd'");
    expect(sentenceBlock).not.toContain("'rm'");
    expect(sentenceBlock).not.toContain("'md'");
    expect(sentenceBlock).not.toContain("'ex'");
  });
});

// ─── AI translation pipeline (background.js executed in a VM sandbox) ───

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

function loadBackground({ fetchImpl, syncSettings = {}, localSettings = {}, localAiConfig = null } = {}) {
  const code = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  const sandbox = {
    console: { warn() {}, log() {}, error() {} },
    URL,
    AbortSignal,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || (async () => { throw new Error('unexpected fetch'); }),
    importScripts: () => {},
    chrome: {
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
        onMessage: { addListener: () => {} }
      },
      webNavigation: { onBeforeNavigate: { addListener: () => {} } },
      tabs: { update: () => {} },
      storage: {
        sync: { get: (defaults, cb) => cb({ ...defaults, ...syncSettings }) },
        local: { get: (defaults, cb) => cb({ ...defaults, ...localSettings }) }
      }
    }
  };
  vm.createContext(sandbox);
  if (localAiConfig) {
    sandbox.self = sandbox;
    sandbox.importScripts = () => { sandbox.SAKURA_AI_CONFIG = localAiConfig; };
  }
  vm.runInContext(code, sandbox, { filename: 'background.js' });
  return sandbox;
}

function translateIn(context, request) {
  return vm.runInContext(`handleTranslation(${JSON.stringify(request)})`, context);
}

test.describe('AI translation pipeline', () => {
  const AI_SETTINGS = { aiBaseUrl: 'https://ai.example.test', aiModel: 'test-model' };

  test('builds chat completions URL from base URL', () => {
    const ctx = loadBackground();
    expect(ctx.buildAiChatUrl('https://ai.example.test')).toBe('https://ai.example.test/v1/chat/completions');
    expect(ctx.buildAiChatUrl('https://ai.example.test/v1')).toBe('https://ai.example.test/v1/chat/completions');
    expect(ctx.buildAiChatUrl('https://example.com/v1/chat/completions')).toBe('https://example.com/v1/chat/completions');
    expect(ctx.buildAiChatUrl('')).toBe('');
  });

  test('sentence translation prefers configured AI endpoint and skips Google/MyMemory', async () => {
    const calls = [];
    const ctx = loadBackground({
      syncSettings: AI_SETTINGS,
      localSettings: { aiApiKey: 'test-key' },
      fetchImpl: async (url, options) => {
        calls.push({ url: String(url), options });
        return jsonResponse({
          choices: [{ message: { content: '{"translation":"你好，世界"}' } }]
        });
      }
    });

    const result = await translateIn(ctx, { text: 'Hello world', type: 'sentence', lang: 'en' });

    expect(result.engine).toBe('ai');
    expect(result.translation).toBe('你好，世界');
    expect(result.model).toBe('test-model');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('https://ai.example.test/v1/chat/completions');
    expect(calls[0].options.headers.Authorization).toBe('Bearer test-key');
    const body = JSON.parse(calls[0].options.body);
    expect(body.model).toBe('test-model');
    expect(body.reasoning_effort).toBe('none');
    expect(body.messages[1].content).toContain('Hello world');
  });

  test('word translation uses AI dictionary result and normalizes fields', async () => {
    const content = '```json\n' + JSON.stringify({
      translation: '你好',
      phonetic: 'həˈloʊ',
      meanings: [
        { partOfSpeech: 'interjection', definitions: [{ definition: '你好' }, { definition: '喂' }] }
      ],
      definitions: [
        { partOfSpeech: 'interjection', definitions: [{ definition: 'used as a greeting', example: 'Hello there!' }] }
      ],
      examples: ['Hello, nice to meet you.']
    }) + '\n```';
    const ctx = loadBackground({
      syncSettings: AI_SETTINGS,
      fetchImpl: async () => jsonResponse({ choices: [{ message: { content } }] })
    });

    const result = await translateIn(ctx, { text: 'hello', type: 'word', lang: 'en' });

    expect(result.engine).toBe('ai');
    expect(result.translation).toBe('你好');
    expect(result.phonetic).toBe('/həˈloʊ/');
    expect(result.meanings[0].partOfSpeech).toBe('interjection');
    expect(result.meanings[0].definitions.map(d => d.definition)).toEqual(['你好', '喂']);
    expect(result.definitions[0].definitions[0]).toEqual({
      definition: 'used as a greeting',
      example: 'Hello there!'
    });
    expect(result.examples).toEqual(['Hello, nice to meet you.']);
  });

  test('falls back to Google when AI request fails', async () => {
    const urls = [];
    const ctx = loadBackground({
      syncSettings: AI_SETTINGS,
      fetchImpl: async (url) => {
        const u = String(url);
        urls.push(u);
        if (u.includes('ai.example.test')) return jsonResponse({ error: 'boom' }, 500);
        if (u.includes('translate.googleapis.com')) {
          return jsonResponse([[['你好', 'hello', null, null, 3]], null, 'en']);
        }
        throw new Error(`unexpected ${u}`);
      }
    });

    const result = await translateIn(ctx, { text: 'Hello world', type: 'sentence', lang: 'en' });

    expect(result.engine).toBe('google');
    expect(result.translation).toBe('你好');
    expect(urls[0]).toContain('ai.example.test');
    expect(urls[1]).toContain('translate.googleapis.com');
  });

  test('skips AI when aiEnabled is false', async () => {
    const urls = [];
    const ctx = loadBackground({
      syncSettings: { ...AI_SETTINGS, aiEnabled: false },
      fetchImpl: async (url) => {
        const u = String(url);
        urls.push(u);
        if (u.includes('translate.googleapis.com')) {
          return jsonResponse([[['你好', 'hello', null, null, 3]], null, 'en']);
        }
        throw new Error(`unexpected ${u}`);
      }
    });

    const result = await translateIn(ctx, { text: 'Hello world', type: 'sentence', lang: 'en' });

    expect(result.engine).toBe('google');
    expect(urls.every(u => !u.includes('ai.example.test'))).toBe(true);
  });

  test('skips AI when endpoint or model is not configured', async () => {
    const urls = [];
    const ctx = loadBackground({
      fetchImpl: async (url) => {
        const u = String(url);
        urls.push(u);
        if (u.includes('translate.googleapis.com')) {
          return jsonResponse([[['你好', 'hello', null, null, 3]], null, 'en']);
        }
        throw new Error(`unexpected ${u}`);
      }
    });

    const result = await translateIn(ctx, { text: 'Hello world', type: 'sentence', lang: 'en' });

    expect(result.engine).toBe('google');
    expect(urls.length).toBe(1);
  });

  test('uses API key, endpoint and model from local ai-config when storage is empty', async () => {
    let captured = null;
    const ctx = loadBackground({
      localAiConfig: {
        apiKey: 'local-config-key',
        baseUrl: 'https://local.example.test',
        model: 'local-model'
      },
      fetchImpl: async (url, options) => {
        captured = { url: String(url), options };
        return jsonResponse({ choices: [{ message: { content: '{"translation":"ok"}' } }] });
      }
    });

    const result = await translateIn(ctx, { text: 'hello', type: 'sentence', lang: 'en' });

    expect(result.engine).toBe('ai');
    expect(result.model).toBe('local-model');
    expect(captured.url).toBe('https://local.example.test/v1/chat/completions');
    expect(captured.options.headers.Authorization).toBe('Bearer local-config-key');
  });
});

// ─── parseGoogleExtendedResponse (copied from background.js) ───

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

  if (data[0] && Array.isArray(data[0])) {
    const translationParts = [];
    for (const segment of data[0]) {
      if (!Array.isArray(segment)) continue;
      if (typeof segment[0] === 'string') {
        translationParts.push(segment[0]);
      }
      if (segment[0] === null && segment.length >= 4) {
        if (segment[2]) result.tgtRomanization = segment[2];
        if (segment[3]) result.srcRomanization = segment[3];
      }
    }
    result.translation = translationParts.join('');
  }

  if (data[1] && Array.isArray(data[1])) {
    for (const entry of data[1]) {
      if (!Array.isArray(entry) || !entry[0]) continue;
      const partOfSpeech = entry[0];
      const detailedEntries = entry[2];
      const definitions = [];
      if (Array.isArray(detailedEntries)) {
        for (const detail of detailedEntries) {
          if (!Array.isArray(detail)) continue;
          definitions.push({ definition: detail[0] });
        }
      }
      if (definitions.length > 0) {
        result.dictionary.push({ partOfSpeech, definitions: definitions.slice(0, 5) });
      }
    }
  }

  for (let i = 2; i < data.length; i++) {
    if (Array.isArray(data[i]) && data[i].length > 0 && Array.isArray(data[i][0])) {
      const block = data[i];
      for (const group of block) {
        if (!Array.isArray(group) || typeof group[0] !== 'string') continue;
        const pos = group[0];
        const defs = group[1];
        if (!Array.isArray(defs)) continue;
        const isDefBlock = defs.every(d => Array.isArray(d) && typeof d[0] === 'string');
        if (!isDefBlock) continue;
        const defItems = [];
        for (const d of defs) {
          defItems.push({
            definition: d[0],
            example: (typeof d[2] === 'string' && d[2].length > 0) ? d[2] : undefined
          });
        }
        if (defItems.length > 0) {
          result.definitions.push({ partOfSpeech: pos, definitions: defItems.slice(0, 3) });
        }
      }
    }
  }

  for (let i = 2; i < data.length; i++) {
    if (Array.isArray(data[i]) && data[i].length > 0) {
      const block = data[i];
      if (Array.isArray(block[0]) && Array.isArray(block[0][0])) {
        const exBlock = block[0];
        for (const ex of exBlock) {
          if (Array.isArray(ex) && typeof ex[0] === 'string') {
            result.examples.push(ex[0].replace(/<[^>]+>/g, ''));
          }
        }
      }
    }
  }

  return result;
}

// ─── parseGoogleExtendedResponse Tests ───

test.describe('parseGoogleExtendedResponse', () => {
  test('extracts translation and romanization', () => {
    const data = [
      [["你好", "hello", null, null, 3], [null, null, "Nǐ hǎo"]],
      null, "en"
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.translation).toBe('你好');
  });

  test('extracts target romanization (pinyin) from segment[2]', () => {
    const data = [
      [["教程", "tutorials", null, null, 3], [null, null, "Jiàochéng", ""]],
      null, "en"
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.translation).toBe('教程');
    expect(result.tgtRomanization).toBe('Jiàochéng');
  });

  test('returns null for null data', () => {
    expect(parseGoogleExtendedResponse(null)).toBeNull();
  });

  test('does not truncate when segment[0] is empty string', () => {
    const data = [
      [["编程", "programming"], ["", ", "], ["在打开", "on open"]],
      null, "en"
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.translation).toBe('编程在打开');
  });

  test('skips non-array segments', () => {
    const data = [
      [["编程", "programming"], null, 42, ["测试", "test"], [null, null, "Biānchéng", ""]],
      null, "en"
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.translation).toBe('编程测试');
    expect(result.tgtRomanization).toBe('Biānchéng');
  });

  test('extracts definitions with examples from dt=md block', () => {
    const data = [
      [["教程", "tutorials", null, null, 3]],
      null, "en", null, null, null, 1, [], null, null, null, null,
      [["noun",
        [["a period of instruction.", "m_en_gbus1084190.008", "a tutorial on English poetry"],
         ["an account or explanation.", "m_en_gbus1084190.014", "he created a tutorial"]],
        "tutorial", 1]]
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.definitions.length).toBe(1);
    expect(result.definitions[0].definitions[0].definition).toContain('period of instruction');
    expect(result.definitions[0].definitions[0].example).toBe('a tutorial on English poetry');
    expect(result.definitions[0].definitions[0].example).not.toContain('m_en_gbus');
  });

  test('handles definitions without examples', () => {
    const data = [
      [["教程", "tutorials"]],
      null, "en", null, null, null, 1, [], null, null, null, null,
      [["noun", [["a period of instruction.", "m_en_gbus1084190.008"]], "tutorial", 1]]
    ];
    const result = parseGoogleExtendedResponse(data);
    expect(result.definitions[0].definitions[0].example).toBeUndefined();
  });
});
