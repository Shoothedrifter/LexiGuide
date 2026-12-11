/** 确定性护栏只检查结构；是否泄露答案由独立判定与离线语义验收负责。 */
export function validateMessage(text: string, previous?: string): { ok: boolean; reasons: string[] } {
  const reasons: string[] = []
  const value = text.trim()
  if (!value) reasons.push('empty')
  if (text.length > 400) reasons.push('characters')
  if (!/^[\x20-\x7E\u00C0-\u024F\u2018-\u201D\u2013-\u2014\s]*$/u.test(value)) reasons.push('english-only')
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(value)) reasons.push('control-character')
  if (/[`*#_]|(?:^|\n)\s*(?:[-+>]\s|\d+[.)]\s)|\[[^\]]*\]\(/.test(value)) reasons.push('plain-text')
  if (/\b(?:EVAL|student_answer|leaks_answer)\s*:/i.test(value)) reasons.push('protocol')
  if ((value.match(/\?/g) ?? []).length !== 1) reasons.push('one-question')
  if (!/\?["')\]]*$/.test(value)) reasons.push('question-last')
  // 常见称谓/缩写不分句；英文撇号与连字符连接的单词计一个词。
  const protectedText = value.replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|St)\./g, (v) => v.replace('.', '\u0000'))
    .replace(/\b(?:e\.g\.|i\.e\.)/g, (v) => v.replaceAll('.', '\u0000'))
  const sentences = protectedText.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? []
  if (sentences.length > 3) reasons.push('sentences')
  if (sentences.some((sentence) => (sentence.match(/[A-Za-z\u00C0-\u024F0-9]+(?:['’\-][A-Za-z\u00C0-\u024F0-9]+)*/g) ?? []).length > 20)) reasons.push('words')
  if (previous && value === previous.trim()) reasons.push('repeated')
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] }
}
