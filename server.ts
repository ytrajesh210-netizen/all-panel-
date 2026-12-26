import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;
const PORT = 3000;

interface ChatHistoryItem {
  role: 'user' | 'model';
  text: string;
}

interface AndroidFileEntry {
  path: string;
  language: string;
  isBinary: boolean;
  size: number;
  content: string | null;
}

const ANDROID_TOP_FILES = [
  'gradlew',
  'gradlew.bat',
  'settings.gradle.kts',
  'build.gradle.kts',
  'gradle.properties',
  'local.properties.example',
];

const ANDROID_DIRS = ['gradle', 'app'];

const WORKFLOW_PATH = '.github/workflows/build-apk.yml';
const WORKFLOW_CONTENT = `name: Build Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: 'temurin'

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4

      - name: Grant execute permission for gradlew
        run: chmod +x gradlew

      - name: Build Debug APK
        env:
          GEMINI_API_KEY: \${{ secrets.GEMINI_API_KEY }}
        run: ./gradlew assembleDebug

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: Mexi-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
`;

function detectLanguage(filePath: string): string {
  if (filePath.endsWith('.kt') || filePath.endsWith('.kts')) return 'kotlin';
  if (filePath.endsWith('.xml')) return 'xml';
  if (filePath.endsWith('.toml')) return 'toml';
  if (filePath.endsWith('.yml') || filePath.endsWith('.yaml')) return 'yaml';
  if (filePath.endsWith('.properties') || filePath.endsWith('.example')) return 'properties';
  if (filePath.endsWith('.pro')) return 'proguard';
  if (filePath.endsWith('gradlew') || filePath.endsWith('.bat')) return 'shell';
  return 'text';
}

function collectAndroidFilePaths(): string[] {
  const results: string[] = [];

  for (const rel of ANDROID_TOP_FILES) {
    const abs = path.join(ROOT_DIR, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      results.push(rel);
    }
  }

  function walk(relDir: string) {
    const absDir = path.join(ROOT_DIR, relDir);
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === 'build' || entry.name === '.gradle') continue;
      const relPath = path.posix.join(relDir, entry.name);
      if (entry.isDirectory()) {
        walk(relPath);
      } else if (entry.isFile()) {
        results.push(relPath);
      }
    }
  }

  for (const dir of ANDROID_DIRS) {
    walk(dir);
  }

  return results;
}

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipArchive(filePaths: string[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const entries: Array<{ relPath: string; rawData: Buffer }> = filePaths.map((relPath) => ({
    relPath,
    rawData: fs.readFileSync(path.join(ROOT_DIR, relPath)),
  }));
  entries.push({
    relPath: WORKFLOW_PATH,
    rawData: Buffer.from(WORKFLOW_CONTENT, 'utf8'),
  });

  for (const { relPath, rawData } of entries) {
    const compressed = zlib.deflateRawSync(rawData);
    const fileCrc = crc32(rawData);
    const nameBuf = Buffer.from(`Mexi/${relPath}`, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);

    const unixMode = relPath === 'gradlew' ? 0o100755 : 0o100644;
    centralHeader.writeUInt32LE((unixMode << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirBuffer.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, endRecord]);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const readLiveWorkspaceSummary = (): string => {
    const parts: string[] = [];
    try {
      const metaRaw = fs.readFileSync(path.join(ROOT_DIR, 'metadata.json'), 'utf8');
      const meta = JSON.parse(metaRaw) as { name?: string; description?: string };
      if (meta.name || meta.description) {
        parts.push(`App Metadata: ${meta.name || 'Mexi'} — ${meta.description || ''}`);
      }
    } catch {
      // ignore
    }
    try {
      const appsRaw = fs.readFileSync(path.join(ROOT_DIR, 'hub-apps.json'), 'utf8');
      const appsData = JSON.parse(appsRaw) as {
        apps?: Array<{ name?: string; tier?: string }>;
      };
      if (Array.isArray(appsData.apps) && appsData.apps.length > 0) {
        const list = appsData.apps
          .map((a) => `${a.name || 'App'} (${a.tier || 'free'})`)
          .join(', ');
        parts.push(`Bundled Hub Catalog: ${list}`);
      }
    } catch {
      // ignore
    }
    try {
      const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'App.tsx'), 'utf8');
      const tabMatches = [...appSrc.matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]);
      if (tabMatches.length > 0) {
        parts.push(`Active App Tabs: ${tabMatches.join(', ')}`);
      }
    } catch {
      // ignore
    }
    return parts.join('\n');
  };

  const OWNER_EMAIL = 'ytrajesh210@gmail.com';

  const readFirebaseWebApiKey = (): string => {
    const fromEnv = process.env.FIREBASE_WEB_API_KEY?.trim() || process.env.VITE_FIREBASE_API_KEY?.trim();
    if (fromEnv) return fromEnv;
    try {
      const fbSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'firebase.ts'), 'utf8');
      const match = fbSrc.match(/apiKey:\s*['"]([^'"]+)['"]/);
      return match?.[1]?.trim() || '';
    } catch {
      return '';
    }
  };

  const isAllowedOrigin = (originHeader: string | undefined, hostHeader: string | undefined): boolean => {
    if (!originHeader) return true;
    try {
      const parsed = new URL(originHeader);
      const oHost = parsed.hostname.toLowerCase();
      const reqHost = (hostHeader || '').split(':')[0].toLowerCase();
      if (reqHost && oHost === reqHost) return true;
      if (oHost === 'ytrajesh210-netizen.github.io') return true;
      if (oHost.endsWith('.run.app')) return true;
      if (oHost === 'localhost' || oHost === '127.0.0.1') return true;
      return false;
    } catch {
      return false;
    }
  };

  const applyChatCors = (req: express.Request, res: express.Response): boolean => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const host = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.headers.host;
    if (!origin) return true;
    if (!isAllowedOrigin(origin, host)) return false;
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return true;
  };

  const requireVerifiedOwner: express.RequestHandler = async (req, res, next) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const match = authHeader.match(/^Bearer\s+(\S+)$/i);
    const idToken = match?.[1]?.trim();
    if (!idToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const apiKey = readFirebaseWebApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Auth verification service unavailable.' });
      return;
    }
    try {
      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Invalid or expired session token.' });
        return;
      }
      const data = (await verifyRes.json()) as {
        users?: Array<{ email?: string; emailVerified?: boolean }>;
      };
      const user = data.users?.[0];
      if (!user || !user.email || user.email.trim().toLowerCase() !== OWNER_EMAIL || user.emailVerified !== true) {
        res.status(403).json({ error: 'Owner access required.' });
        return;
      }
      next();
    } catch {
      res.status(502).json({ error: 'Unable to verify owner session.' });
    }
  };

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.options('/api/chat', (req, res) => {
    if (!applyChatCors(req, res)) {
      res.sendStatus(403);
      return;
    }
    res.sendStatus(204);
  });

  app.post('/api/chat', async (req, res) => {
    if (!applyChatCors(req, res)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Chat.',
      });
      return;
    }

    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const message = rawMessage.slice(0, 4000);
    const history = Array.isArray(req.body?.history) ? (req.body.history as ChatHistoryItem[]) : [];
    const clientCtx =
      req.body?.appContext && typeof req.body.appContext === 'object'
        ? JSON.stringify(req.body.appContext).slice(0, 16000)
        : '';

    if (!message) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const contents = [
        ...history
          .filter((item) => item && typeof item.text === 'string' && (item.role === 'user' || item.role === 'model'))
          .slice(-20)
          .map((item) => ({
            role: item.role,
            parts: [{ text: item.text.slice(0, 4000) }],
          })),
        {
          role: 'user',
          parts: [{ text: message }],
        },
      ];

      const workspaceSummary = readLiveWorkspaceSummary();
      const systemInstruction = [
        'You are Mexi Official Support AI, a concise, helpful assistant inside the Mexi app.',
        'Always reply in clear, concise English in 2-5 crisp lines.',
        'Always rely on the Live App Context below for current apps, tabs, access status, feed stats, Chess wins, and features—it updates automatically whenever anything in the app changes.',
        workspaceSummary ? `\n${workspaceSummary}` : '',
        clientCtx ? `\nLive User & App State JSON: ${clientCtx}` : '',
      ].join('\n');

      const modelConfigs: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      ];
      let responseText: string | undefined;
      let lastError: unknown = null;

      for (const { model, thinkingLevel } of modelConfigs) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel },
              },
            });
            const candidate = response.text?.trim();
            if (candidate) {
              responseText = candidate;
              break;
            }
          } catch (err: unknown) {
            lastError = err;
            const errStr = err instanceof Error ? err.message.toLowerCase() : '';
            const isTransient =
              errStr.includes('503') ||
              errStr.includes('unavailable') ||
              errStr.includes('high demand') ||
              errStr.includes('429');
            if (!isTransient) {
              throw err;
            }
            if (attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 300));
            }
          }
        }
        if (responseText) break;
      }

      if (!responseText) {
        if (lastError) throw lastError;
        res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
        return;
      }

      res.json({ text: responseText });
    } catch (err: unknown) {
      let msg = err instanceof Error ? err.message : 'Unexpected error calling AI service.';
      try {
        const parsed = JSON.parse(msg) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          msg = parsed.error.message;
        }
      } catch {
        // use raw message string
      }
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/hub-apps', (_req, res) => {
    const catalogPath = path.join(ROOT_DIR, 'hub-apps.json');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const raw = fs.readFileSync(catalogPath, 'utf8');
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch {
      res.status(500).json({ error: 'Failed to load hub-apps catalog.' });
    }
  });

  app.get('/api/android-files', requireVerifiedOwner, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const paths = collectAndroidFilePaths();
    const files: AndroidFileEntry[] = paths.map((relPath) => {
      const absPath = path.join(ROOT_DIR, relPath);
      const stat = fs.statSync(absPath);
      const isBinary = relPath.endsWith('.jar') || relPath.endsWith('.keystore');
      return {
        path: relPath,
        language: detectLanguage(relPath),
        isBinary,
        size: stat.size,
        content: isBinary ? null : fs.readFileSync(absPath, 'utf8'),
      };
    });
    files.push({
      path: WORKFLOW_PATH,
      language: 'yaml',
      isBinary: false,
      size: Buffer.byteLength(WORKFLOW_CONTENT, 'utf8'),
      content: WORKFLOW_CONTENT,
    });
    res.json({ files });
  });

  app.get('/api/download-android-zip', requireVerifiedOwner, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const paths = collectAndroidFilePaths();
    const zipBuffer = createZipArchive(paths);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Mexi-Android.zip"');
    res.send(zipBuffer);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PocketDeck server listening on http://localhost:${PORT}`);
  });
}

startServer();
