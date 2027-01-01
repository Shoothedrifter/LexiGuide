import { workOwner } from './learner-work'

import { cityLesson, seedLesson, seedWords, type Gloss, type ReadingLesson } from './reading-lessons'

export const cityGlosses = cityLesson.glosses
interface WordCard extends Gloss {
  id: string
  source?: { title: string; sentence: string; sentenceId?: string }
  due: string
  step: number
  lastReview?: string
  lastKnown?: boolean
  starred?: boolean
}
export interface WordPack { id: string; title: string; cards: WordCard[] }
export const libraryKey = () => 'lexiguide.words.v1.' + workOwner()
export function dayAfter(days = 0, now = new Date()) {
  const date = new Date(now)
  date.setDate(date.getDate() + days)
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
export function loadPacks(key = libraryKey()): WordPack[] {
  const data = localStorage.getItem(key)
  const packs: WordPack[] = data ? JSON.parse(data) : [{ id: cityLesson.wordPack, title: cityLesson.wordPackTitle, cards: [] }]
  if (!packs.some(p => p.id === seedLesson.wordPack)) {
    packs.push({ id: seedLesson.wordPack, title: seedLesson.wordPackTitle,
      cards: seedWords.map(word => ({ ...word, due: '', step: 0 })) })
  }
  return packs
}
export async function changePacks<T>(change: (packs: WordPack[]) => T) {
  const key = libraryKey()
  const save = () => {
    const packs = loadPacks(key)
    const result = change(packs)
    localStorage.setItem(key, JSON.stringify(packs))
    window.dispatchEvent(new Event('wordpackschange'))
    return result
  }
  return navigator.locks ? navigator.locks.request(key, save) : save()
}
export function collectWord(lesson: ReadingLesson, gloss: Gloss, sentence: string, sentenceId: string) {
  return changePacks(packs => {
    let pack = packs.find(p => p.id === lesson.wordPack)
    if (!pack) {
      pack = { id: lesson.wordPack, title: lesson.wordPackTitle, cards: [] }
      packs.push(pack)
    }
    const existing = pack.cards.find(c => c.id === gloss.term)
    if (existing) {
      // Add provenance to older cards without resetting edits or spaced review progress.
      if (existing.source?.sentence === sentence) existing.source.sentenceId ??= sentenceId
      return
    }
    pack.cards.push({
      ...gloss, id: gloss.term, source: { title: lesson.title, sentence, sentenceId }, due: dayAfter(), step: 0,
    })
  })
}
export function reviewCard(packId: string, cardId: string, review: string, known: boolean) {
  return changePacks(packs => {
    const card = packs.find(p => p.id === packId)?.cards.find(c => c.id === cardId)
    if (!card) throw Error('This word is no longer in the pack.')
    if (card.lastReview === review || card.due > dayAfter()) return card.lastKnown ?? known
    const intervals = [1, 3, 7, 21]
    card.due = dayAfter(intervals[known ? card.step : 0])
    card.step = known ? Math.min(card.step + 1, intervals.length - 1) : 0
    card.lastReview = review
    card.lastKnown = known
    return known
  })
}
