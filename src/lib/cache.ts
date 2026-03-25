import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { logWarn } from "@/lib/logger";
import type { Brief, RefreshState } from "@/lib/types";

const DATA_DIR = path.join(process.cwd(), ".data");
const BRIEF_FILE = path.join(DATA_DIR, "latest-brief.json");
const REFRESH_FILE = path.join(DATA_DIR, "refresh-state.json");
const OPENAI_DEBUG_FILE = path.join(DATA_DIR, "last-openai-response.json");

function isFileNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

/**
 * Reads a JSON file from the local project cache and returns `null` when the
 * file does not exist or cannot be parsed safely.
 */
async function readJsonFile<T>(filePath: string, label: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return null;
    }

    logWarn("cache", `Failed to read ${label}; ignoring cached value.`, {
      filePath,
      error: error instanceof Error ? error.message : "Unknown error"
    });
    return null;
  }
}

export async function readCachedBrief(): Promise<Brief | null> {
  return readJsonFile<Brief>(BRIEF_FILE, "cached brief");
}

export async function writeCachedBrief(brief: Brief): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(BRIEF_FILE, JSON.stringify(brief, null, 2), "utf8");
}

export async function readRefreshState(): Promise<RefreshState | null> {
  return readJsonFile<RefreshState>(REFRESH_FILE, "refresh state");
}

export async function writeRefreshState(state: RefreshState): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(REFRESH_FILE, JSON.stringify(state, null, 2), "utf8");
}

export async function writeOpenAIDebugPayload(payload: unknown): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(OPENAI_DEBUG_FILE, JSON.stringify(payload, null, 2), "utf8");
}
