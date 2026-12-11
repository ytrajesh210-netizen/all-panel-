import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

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

  app.post('/api/chat', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable AI Chat.',
      });
      return;
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const history = Array.isArray(req.body?.history) ? (req.body.history as ChatHistoryItem[]) : [];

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
          .map((item) => ({
            role: item.role,
            parts: [{ text: item.text }],
          })),
        {
          role: 'user',
          parts: [{ text: message }],
        },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents,
        config: {
          systemInstruction:
            'You are Mexi Assistant, a concise, helpful mobile AI companion running inside an Android Material 3 app. Keep answers clear, accurate, and easy to scan.',
        },
      });

      const text = response.text?.trim();
      if (!text) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      res.json({ text });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected error calling Gemini API.';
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

  app.get('/api/android-files', (_req, res) => {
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

  app.get('/api/download-android-zip', (_req, res) => {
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
