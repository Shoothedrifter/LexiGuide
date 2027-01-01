import { clientHeaders } from '../../shared/client-headers'
import { TASKS } from '../../shared/tasks'
import seed from '../../shared/seed-shelf.json'

export interface Gloss { term: string; meaning: string; chinese: string }
export interface ReadingLesson {
  id: string
  grade?: string
  topic?: string
  genre?: string
  wordCount?: number
  minutes?: number
  pack: string
  title: string
  content: string
  description: string
  descriptionZh: string
  prediction: { en: string; zh: string }
  reader: string
  preview: string
  wordPack: string
  wordPackTitle: string
  glosses: Record<string, Gloss>
}

// The legacy catalogue uses line breaks within paragraphs. Match the four
// numbered paragraphs of reading-01.v1 used by the evidence and hint views.
const cityLines = TASKS.reading[0].content.split('\n')
export const cityLesson: ReadingLesson = {
  // Offline fallback metadata for these two immutable versions, from content/manifest.json.
  grade: 'F1', topic: 'friendship', genre: 'story', wordCount: 85, minutes: 6,
  ...TASKS.reading[0], pack: 'reading-01.v1', reader: '#read-city', preview: '#read/preview',
  content: [[0, 2], [2, 5], [5, 7], [7, 8]].map(([a, b]) => cityLines.slice(a, b).join(' ')).join('\n'),
  description: 'Read Leo’s story and look for the moment his new city starts to feel like home.',
  descriptionZh: '讀讀 Leo 的故事，找出他何時開始覺得這座新城市像家一樣。',
  prediction: { en: 'What might help Leo feel at home? (Optional)', zh: '你猜甚麼會令 Leo 覺得自在？（選填）' },
  wordPack: 'reading', wordPackTitle: 'Words from my reading',
  glosses: {
    p1s1: { term: 'city', meaning: 'A large place where many people live and work.', chinese: '城市' },
    p2s2: { term: 'bench', meaning: 'A long seat for several people.', chinese: '長椅' },
    p4s1: { term: 'park', meaning: 'An open public space with plants or grass.', chinese: '公園' },
  },
}
export const seedLesson: ReadingLesson = {
  grade: 'F2', topic: 'gardening', genre: 'story', wordCount: 83, minutes: 6,
  id: 'seed-shelf', pack: seed.pack, title: seed.title, reader: '#read/seed-shelf', preview: '#read/seed-shelf/preview',
  description: 'Find out how Bea and Tom help their classmates share seeds from the school garden.',
  content: [...new Set(seed.sentences.map(s => s.paragraph))].map(p =>
    seed.sentences.filter(s => s.paragraph === p).map(s => s.text).join(' ')).join('\n'),
  descriptionZh: '看看 Bea 和 Tom 如何幫同學分享學校花園的種子。',
  prediction: { en: 'What might a visitor need to know before taking seeds? (Optional)', zh: '你猜訪客拿走種子前，會想知道甚麼？（選填）' },
  wordPack: 'seed-shelf', wordPackTitle: 'The Seed Shelf words', glosses: seed.glosses,
}
export const readingLessons = [cityLesson, seedLesson]
export const seedWords = seed.sentences.flatMap(s => {
  const gloss = seedLesson.glosses[s.id]
  return gloss ? [{ ...gloss, id: gloss.term, source: { title: seed.title, sentence: s.text } }] : []
})

interface PackSummary {
  packId: string
  version: string
  title: string
  grade: string
  genre: string
  topic: string
  wordCount: number
}
interface PublicPreview extends PackSummary {
  sentences: { id: string; paragraph: number; text: string }[]
  glosses: Record<string, Gloss>
}

async function getPackData<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/packs' + path, { headers: clientHeaders(), cache: 'no-store', signal })
  if (!response.ok) throw new Error('Reading catalogue unavailable')
  return response.json()
}

async function loadLesson(row: PackSummary, signal?: AbortSignal): Promise<ReadingLesson> {
  // Keep the two original hashes and storage keys tied to their original versions.
  const legacy = [cityLesson, seedLesson].find(item => item.pack === row.version)
  if (legacy) return legacy
  const data = await getPackData<PublicPreview>('/' + encodeURIComponent(row.packId) + '/' +
    encodeURIComponent(row.version), signal)
  if (data.packId !== row.packId || data.version !== row.version) throw new Error('Reading version changed')
  const paragraphs = new Map<number, string[]>()
  for (const sentence of data.sentences) {
    const lines = paragraphs.get(sentence.paragraph) ?? []
    lines.push(sentence.text)
    paragraphs.set(sentence.paragraph, lines)
  }
  const reader = '#read/' + encodeURIComponent(row.version)
  return {
    grade: row.grade, genre: row.genre, topic: row.topic, wordCount: row.wordCount,
    id: row.version, pack: row.version, title: data.title, reader, preview: reader + '/preview',
    description: row.grade + ' · ' + row.wordCount + ' words',
    descriptionZh: row.grade + ' · ' + row.wordCount + ' 個英文詞',
    content: [...paragraphs.values()].map(lines => lines.join(' ')).join('\n'),
    prediction: { en: 'What do you expect to read about? (Optional)', zh: '你猜文章會說甚麼？（選填）' },
    wordPack: row.version, wordPackTitle: data.title + ' words', glosses: data.glosses,
  }
}

// Both the bookshelf and teacher picker consume the same snapshot. Never expose
// half of a new release when one of its previews fails or the user switches.
export async function fetchPracticePacks(signal?: AbortSignal): Promise<ReadingLesson[]> {
  const rows = await getPackData<PackSummary[]>('', signal)
  const lessons = await Promise.all(rows.map(row => loadLesson(row, signal)))
  if (!signal?.aborted) readingLessons.splice(0, readingLessons.length, ...lessons)
  return lessons
}
