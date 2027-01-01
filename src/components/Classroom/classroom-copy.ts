import { uiCopy, uiText } from '../../lib/ui-copy'
import { useLocale } from '../../lib/locale'
import type { Kind, Role } from './demo-api'

const roles = { student: '學生', teacher: '教師', parent: '家長' }
const activities = { reading: '閱讀', writing: '寫作', words: '詞彙', check: '獨立練習', all: '全部' }
const errors: Record<string, string> = {
  [uiCopy.staleSubmission.en]: uiCopy.staleSubmission.zh,
  [uiCopy.subjectLine.en]: uiCopy.subjectLine.zh,
  'Invalid classroom action.': '課室操作無效，請重新整理後重試。',
  'This request has already been used.': '這項操作已執行，請重新整理課室。',
  'Choose an available writing task.': '請選擇可用的寫作任務。',
  'Could not publish.': '未能發佈作業，請重試。',
  'Could not save.': '未能儲存課室資料，請重試。',
  'Could not return work.': '未能發還作業，請重試。',
  'Could not submit.': '未能提交作業，請重試。',
  'Could not create a classroom.': '未能建立課室，請重試。',
  'Could not open the demo classroom.': '未能開啟示範課室，請重試。',
  'Could not load classroom.': '未能載入課室，請重試。',
  'Could not save the note.': '未能儲存備忘，請重試。',
  'Demo classroom unavailable.': '示範課室暫時無法使用。',
  'Finish the reading before submitting.': '請先完成閱讀，再提交作業。',
  'Choose an available reading for this activity.': '請選擇可用的閱讀題包。',
  'Open the current submission before returning feedback.': '請先開啟最新提交的版本，再發還評語。',
  'This classroom link does not allow that action.': '這個課室連結沒有此操作的權限。',
  'Library limit reached.': '資料庫已滿。',
  'Version limit reached.': '已達版本數目上限。',
  'Choose a valid due date.': '請選擇有效的截止日期。',
  'Classroom library item unavailable.': '這項課室資料已無法使用。',
}

export function useClassroomCopy() {
  const { t, lang } = useLocale()
  return {
    t, lang, copy: uiText(lang),
    roleName: (role: Role) => t(role, roles[role]),
    activityName: (kind: Kind | 'all') => t(kind, activities[kind]),
    errorMessage: (message: string) => t(message, errors[message] ?? '未能完成操作，請檢查資料或連線後重試。'),
  }
}
