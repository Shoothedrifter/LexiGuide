import { TASKS } from '../../shared/tasks'
import seed from '../../shared/seed-shelf.json'

export interface Gloss { term: string; meaning: string; chinese: string }
export interface ReadingLesson {
  id: string
  pack: string
  title: string
  content: string
  description: string
  prediction: { en: string; zh: string }
  reader: string
  preview: string
  wordPack: string
  wordPackTitle: string
  glosses: Record<string, Gloss>
}

export const cityLesson: ReadingLesson = {
  ...TASKS.reading[0], pack: 'reading-01.v1', reader: '#read-city', preview: '#read/preview',
  description: 'Read Leo’s story and look for the moment his new city starts to feel like home.',
  prediction: { en: 'What might help Leo feel at home? (Optional)', zh: '你猜甚麼會令 Leo 覺得自在？（選填）' },
  wordPack: 'reading', wordPackTitle: 'Words from my reading',
  glosses: {
    p1s1: { term: 'city', meaning: 'A large place where many people live and work.', chinese: '城市' },
    p2s2: { term: 'bench', meaning: 'A long seat for several people.', chinese: '長椅' },
    p4s1: { term: 'park', meaning: 'An open public space with plants or grass.', chinese: '公園' },
  },
}
export const seedLesson: ReadingLesson = {
  id: 'seed-shelf', pack: seed.pack, title: seed.title, reader: '#read/seed-shelf', preview: '#read/seed-shelf/preview',
  description: 'Find out how Bea and Tom help their classmates share seeds from the school garden.',
  content: [...new Set(seed.sentences.map(s => s.paragraph))].map(p =>
    seed.sentences.filter(s => s.paragraph === p).map(s => s.text).join(' ')).join('\n'),
  prediction: { en: 'What might a visitor need to know before taking seeds? (Optional)', zh: '你猜訪客拿走種子前，會想知道甚麼？（選填）' },
  wordPack: 'seed-shelf', wordPackTitle: 'The Seed Shelf words', glosses: seed.glosses,
}
export const readingLessons = [cityLesson, seedLesson]
export const seedWords = seed.sentences.flatMap(s => {
  const gloss = seedLesson.glosses[s.id]
  return gloss ? [{ ...gloss, id: gloss.term, source: { title: seed.title, sentence: s.text } }] : []
})
