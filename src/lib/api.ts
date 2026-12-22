import type {
  DictLookupResult,
  FamilyPairResponse,
  OcrWordCandidate,
  SyncBundle,
  SyncPullResponse,
  SyncPushResponse,
} from '@shared/models';

export async function lookupDictWord(word: string): Promise<DictLookupResult> {
  const res = await fetch(`/api/dict/lookup?word=${encodeURIComponent(word)}`);
  if (!res.ok) {
    throw new Error('查词失败');
  }
  return (await res.json()) as DictLookupResult;
}

export async function lookupDictBatch(words: string[]): Promise<DictLookupResult[]> {
  const res = await fetch('/api/dict/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ words }),
  });
  if (!res.ok) {
    throw new Error('批量查词失败');
  }
  const data = (await res.json()) as { results: DictLookupResult[] };
  return data.results;
}

export async function fetchOcrStatus(): Promise<{ configured: boolean; model: string | null }> {
  const res = await fetch('/api/ocr/status');
  if (!res.ok) return { configured: false, model: null };
  return (await res.json()) as { configured: boolean; model: string | null };
}

export async function parseTextbookPhoto(
  imageDataUrl: string,
): Promise<{ unitHint?: string; words: OcrWordCandidate[] }> {
  const res = await fetch('/api/ocr/word-list', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageDataUrl }),
  });
  const data = (await res.json()) as { unitHint?: string; words?: OcrWordCandidate[]; error?: string };
  if (!res.ok) {
    throw new Error(data.error || '拍照识别失败');
  }
  return {
    unitHint: data.unitHint,
    words: data.words || [],
  };
}

export async function pairFamilyApi(
  familyCode: string,
  passcode: string,
): Promise<FamilyPairResponse> {
  const res = await fetch('/api/sync/pair', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ familyCode, passcode }),
  });
  const data = (await res.json()) as FamilyPairResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || '家庭同步配对失败');
  }
  return data;
}

export async function pushSyncApi(
  familyCode: string,
  familyToken: string,
  bundle: SyncBundle,
): Promise<SyncPushResponse> {
  const res = await fetch('/api/sync/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-family-code': familyCode,
      'x-family-token': familyToken,
    },
    body: JSON.stringify(bundle),
  });
  const data = (await res.json()) as SyncPushResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || '同步上传失败');
  }
  return data;
}

export async function pullSyncApi(
  familyCode: string,
  familyToken: string,
  since?: string | null,
): Promise<SyncPullResponse> {
  const qs = since ? `?since=${encodeURIComponent(since)}` : '';
  const res = await fetch(`/api/sync/pull${qs}`, {
    headers: {
      'x-family-code': familyCode,
      'x-family-token': familyToken,
    },
  });
  const data = (await res.json()) as SyncPullResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || '同步拉取失败');
  }
  return data;
}
