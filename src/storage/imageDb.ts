import type { StoredImageRecord } from '../types';

const DB_NAME = 'colorblind-views-db';
const DB_VERSION = 1;
const STORE_IMAGES = 'images';
const MAX_HISTORY_ITEMS = 8;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('このブラウザでは IndexedDB が利用できません。'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_IMAGES)) {
        const store = db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB を開けませんでした。'));
  });
}

export async function saveImageRecord(record: StoredImageRecord): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      tx.objectStore(STORE_IMAGES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('画像の保存に失敗しました。'));
    });

    // 古い履歴を上限以内に整理
    const all = await listImageRecords();
    if (all.length > MAX_HISTORY_ITEMS) {
      const toDelete = all.slice(MAX_HISTORY_ITEMS);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_IMAGES, 'readwrite');
        const store = tx.objectStore(STORE_IMAGES);
        for (const item of toDelete) {
          store.delete(item.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('古い履歴の削除に失敗しました。'));
      });
    }
  } finally {
    db.close();
  }
}

export async function listImageRecords(): Promise<StoredImageRecord[]> {
  const db = await openDb();
  try {
    return await new Promise<StoredImageRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readonly');
      const req = tx.objectStore(STORE_IMAGES).getAll();
      req.onsuccess = () => {
        const items = (req.result as StoredImageRecord[]) ?? [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error ?? new Error('画像履歴の読み込みに失敗しました。'));
    });
  } finally {
    db.close();
  }
}

export async function deleteImageRecord(id: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      tx.objectStore(STORE_IMAGES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('画像の削除に失敗しました。'));
    });
  } finally {
    db.close();
  }
}

export async function clearAllImageRecords(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      tx.objectStore(STORE_IMAGES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('画像データの消去に失敗しました。'));
    });
  } finally {
    db.close();
  }
}
