import { useLocale } from '../../lib/locale'
import type { Kind, Role } from './demo-api'

const roles = { student: '學生', teacher: '教師', parent: '家長' }
const activities = { reading: '閱讀', writing: '寫作', words: '詞彙', check: '獨立練習', all: '全部' }
const errors: Record<string, string> = {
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
    t, lang,
    roleName: (role: Role) => t(role, roles[role]),
    activityName: (kind: Kind | 'all') => t(kind, activities[kind]),
    errorMessage: (message: string) => t(message, errors[message] ?? '未能完成操作，請檢查資料或連線後重試。'),
  }
}
