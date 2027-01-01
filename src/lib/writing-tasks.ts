export interface WritingSubmission {
  text: string
  subject?: string
}

export const minimumStoryWords = 8

export function writingReadyForReview(message: WritingSubmission, email: boolean) {
  return email ? Boolean(message.text.trim() && message.subject?.trim())
    : message.text.trim().split(/\s+/).filter(Boolean).length >= minimumStoryWords
}

export const shortEmail = {
  writingTask: 'seed-swap-email.v1',
  title: 'A seed swap invitation',
  audience: 'Sam, a new classmate',
  prompt: 'Write a short email inviting Sam to the school seed swap. Tell Sam when and where to meet, what to bring, and ask for a reply.',
  rubric: 'Use an informative subject, give the meeting details and end with a clear request for a reply.',
  notes: ['Why are you inviting Sam?', 'When and where will you meet?', 'What should Sam bring?', 'How will you ask for a reply?'],
  checks: ['My subject tells Sam what the email is about.', 'I included when and where to meet and what to bring.', 'I greeted Sam, asked for a reply and signed off.'],
}

export const personalTasks = {
  story: { title: 'My Best Day', audience: 'A classmate', prompt: 'Tell a classmate about a day you remember. Include where it happened, what changed and how you felt.' },
  journal: { title: 'One thing I noticed', audience: 'My future self', prompt: 'Write about a small detail you noticed today. Tell your future self why it mattered.' },
  email: shortEmail,
}
