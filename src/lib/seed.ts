import type { WordBook, WordItem } from '@shared/models';
import { db, getOrCreateSettings } from './db';
import { createInitialMemoryState } from './fsrs';

const ROOT_TEXTBOOK_ID = 'folder-root-textbook';
const ROOT_TUTORING_ID = 'folder-root-tutoring';
const ROOT_DAILY_ID = 'folder-root-daily';
const STARTER_UNIT_ID = 'starter-unit-animals-fruits';

const STARTER_WORDS: Array<Omit<WordItem, 'id' | 'bookId' | 'createdAt' | 'updatedAt'>> = [
  { text: 'apple', phoneticUS: '/ˈæp.əl/', phoneticUK: '/ˈæp.əl/', meaning: '苹果', pos: 'n.', exampleEn: 'I eat a red apple.', exampleZh: '我吃一个红苹果。', emoji: '🍎', tags: ['水果', '高频'] },
  { text: 'banana', phoneticUS: '/bəˈnæn.ə/', phoneticUK: '/bəˈnɑː.nə/', meaning: '香蕉', pos: 'n.', exampleEn: 'The monkey likes bananas.', exampleZh: '小猴子喜欢香蕉。', emoji: '🍌', tags: ['水果'] },
  { text: 'cat', phoneticUS: '/kæt/', phoneticUK: '/kæt/', meaning: '小猫', pos: 'n.', exampleEn: 'The cute cat says meow.', exampleZh: '可爱的小猫喵喵叫。', emoji: '🐱', tags: ['动物', '高频'] },
  { text: 'dog', phoneticUS: '/dɔːɡ/', phoneticUK: '/dɒɡ/', meaning: '小狗', pos: 'n.', exampleEn: 'My dog loves to run.', exampleZh: '我的小狗喜欢奔跑。', emoji: '🐶', tags: ['动物', '高频'] },
  { text: 'elephant', phoneticUS: '/ˈel.ə.fənt/', phoneticUK: '/ˈel.ɪ.fənt/', meaning: '大象', pos: 'n.', exampleEn: 'The elephant has a long nose.', exampleZh: '大象有长长的鼻子。', emoji: '🐘', tags: ['动物'] },
  { text: 'panda', phoneticUS: '/ˈpæn.də/', phoneticUK: '/ˈpæn.də/', meaning: '大熊猫', pos: 'n.', exampleEn: 'The panda is black and white.', exampleZh: '大熊猫是黑白相间的。', emoji: '🐼', tags: ['动物'] },
  { text: 'sun', phoneticUS: '/sʌn/', phoneticUK: '/sʌn/', meaning: '太阳', pos: 'n.', exampleEn: 'The sun shines brightly.', exampleZh: '太阳明亮地照耀着。', emoji: '☀️', tags: ['自然'] },
  { text: 'rainbow', phoneticUS: '/ˈreɪn.boʊ/', phoneticUK: '/ˈreɪn.bəʊ/', meaning: '彩虹', pos: 'n.', exampleEn: 'Look at the colorful rainbow!', exampleZh: '快看那道彩色彩虹！', emoji: '🌈', tags: ['自然'] },
  { text: 'pencil', phoneticUS: '/ˈpen.səl/', phoneticUK: '/ˈpen.səl/', meaning: '铅笔', pos: 'n.', exampleEn: 'I draw a star with my pencil.', exampleZh: '我用铅笔画一颗星星。', emoji: '✏️', tags: ['文具', '听写重点'] },
  { text: 'happy', phoneticUS: '/ˈhæp.i/', phoneticUK: '/ˈhæp.i/', meaning: '开心的', pos: 'adj.', exampleEn: 'I am so happy today!', exampleZh: '我今天太开心了！', emoji: '😄', tags: ['日常', '高频'] },
];

export async function ensureInitialData(): Promise<void> {
  await getOrCreateSettings();
  const bookCount = await db.books.count();
  if (bookCount > 0) return;

  const now = new Date();
  const nowIso = now.toISOString();

  const starterFolders: WordBook[] = [
    {
      id: ROOT_TEXTBOOK_ID,
      parentId: null,
      title: '校内课本',
      description: '可按学期、Unit 1–6 建立子目录',
      coverEmoji: '🏫',
      color: 'orange',
      kind: 'textbook',
      sortOrder: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: STARTER_UNIT_ID,
      parentId: ROOT_TEXTBOOK_ID,
      title: 'Unit 1 动物与生活（体验）',
      description: '内置体验单元，可以在家长工作台随时改名、移动或批量生成 Unit 1–6',
      coverEmoji: '📘',
      color: 'sky',
      kind: 'unit',
      sortOrder: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: ROOT_TUTORING_ID,
      parentId: null,
      title: '课外补习班',
      description: '按机构 / 班级 / 周次归类课外作业词',
      coverEmoji: '🎒',
      color: 'purple',
      kind: 'tutoring',
      sortOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
    {
      id: ROOT_DAILY_ID,
      parentId: null,
      title: '日常积累',
      description: '绘本、动画片、生活里随时学到的生词',
      coverEmoji: '🌟',
      color: 'emerald',
      kind: 'daily',
      sortOrder: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    },
  ];

  const words: WordItem[] = STARTER_WORDS.map((w, idx) => ({
    ...w,
    id: `starter-w-${idx + 1}`,
    bookId: STARTER_UNIT_ID,
    createdAt: new Date(now.getTime() + idx * 1000).toISOString(),
    updatedAt: nowIso,
    deletedAt: null,
  }));

  const mems = words.map((w) => createInitialMemoryState(w.id, now));

  await db.transaction('rw', [db.books, db.words, db.memoryStates], async () => {
    await db.books.bulkPut(starterFolders);
    await db.words.bulkPut(words);
    await db.memoryStates.bulkPut(mems);
  });
}
