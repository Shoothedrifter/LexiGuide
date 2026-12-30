import { practiceActivities, startingSkills } from './practice-catalog'
import { personalTasks } from './writing-tasks'
import { readingLessons } from './reading-lessons'
import { loadStudent } from './store'

// Visitors can refresh their tab without sharing a draft with the next browser session.
export function guestWorkOwner() {
  const key = 'lexiguide.work.guest'
  let owner = sessionStorage.getItem(key)
  if (!owner) {
    owner = 'guest-' + crypto.randomUUID()
    sessionStorage.setItem(key, owner)
  }
  return owner
}
export function workOwner() {
  return loadStudent()?.studentId ?? guestWorkOwner()
}
function guestFiles() {
  const owner = guestWorkOwner()
  return [
    { storage: localStorage, prefix: 'lexiguide.words.v1.', suffix: '' },
    ...Object.keys(practiceActivities).map(id => ({ storage: localStorage, prefix: 'lexiguide.practice.v1.', suffix: '.' + id })),
    ...startingSkills.map(id => ({ storage: localStorage, prefix: 'lexiguide.starting-check.', suffix: '.' + id })),
    ...Object.keys(personalTasks).map(task => ({ storage: localStorage, prefix: 'lexiguide.composition.', suffix: '.' + task })),
    ...readingLessons.map(lesson => ({ storage: sessionStorage, prefix: 'lexiguide.preview.', suffix: '.' + lesson.id })),
  ].map(file => ({ ...file, oldKey: file.prefix + owner + file.suffix }))
}
export function hasGuestWork() {
  return guestFiles().some(file => file.storage.getItem(file.oldKey) !== null)
}
export function attachGuestWork(studentId: string) {
  for (const file of guestFiles()) {
    const value = file.storage.getItem(file.oldKey)
    const key = file.prefix + studentId + file.suffix
    if (value !== null && file.storage.getItem(key) === null) {
      file.storage.setItem(key, value)
      file.storage.removeItem(file.oldKey)
    }
  }
}
