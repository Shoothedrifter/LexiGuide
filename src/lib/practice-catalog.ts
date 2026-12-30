export const practiceActivities = {
  school: { title: 'School practice', activity: 'Finding a clue', lang: 'en', passage: 'Rain tapped the bus shelter. Ella folded her dry umbrella only after the doors opened.',
    questions: [
      { prompt: 'Where did Ella wait?', options: ['Under the shelter', 'Inside her house', 'On a bridge'], answer: 0, why: 'The first sentence names the bus shelter.' },
      { prompt: 'Why did Ella keep the umbrella open?', options: ['To signal the driver', 'To stay dry outside', 'To carry her books'], answer: 1, why: 'It was raining, and she waited until the bus doors opened.' },
    ] },
  dse: { title: 'DSE skills practice', activity: 'Read a short notice', lang: 'en', passage: 'Library notice: Friday’s book swap has moved from the courtyard to Room 12 because of rain. Bring one book. The starting time is still 4 pm.',
    questions: [
      { prompt: 'What changed?', options: ['The starting time', 'The number of books', 'The meeting place'], answer: 2, why: 'The notice moves the swap to Room 12.' },
      { prompt: 'Which detail should a visitor still follow?', options: ['Arrive at 4 pm', 'Wait outside', 'Bring twelve books'], answer: 0, why: 'The notice keeps the original starting time.' },
    ] },
  game: { title: 'Word builder', activity: 'Build a word, then use it', lang: 'en', passage: 'Anya read the directions. When she reached the bridge, she wanted to read them again.',
    questions: [
      { prompt: 'Which parts build a word meaning “read again”?', options: ['un + read', 're + read', 'read + er'], answer: 1, why: 'The prefix re- can mean again. Re- and read form reread.' },
      { prompt: 'Which action fits the story?', options: ['Anya rereads the directions.', 'Anya writes a new map.', 'Anya puts the directions away.'], answer: 0, why: 'She wants to read the same directions a second time.' },
    ] },
  chinese: { title: '中文閱讀', activity: '從短文找線索', lang: 'zh-Hant', passage: '放學後，阿晴看見課室窗台上有一盆小花。泥土乾了，她便用水樽裏剩下的水給花澆水。第二天，她又到窗邊看看。',
    questions: [
      { prompt: '阿晴在哪裏看見小花？', options: ['走廊門口', '操場中央', '課室窗台'], answer: 2, why: '第一句說，小花放在課室窗台上。' },
      { prompt: '哪個線索解釋阿晴為甚麼澆水？', options: ['已經放學', '泥土乾了', '第二天到了'], answer: 1, why: '「泥土乾了」說明小花需要水。' },
    ] },
}

export const startingSkills = ['reading', 'words', 'writing', 'speaking'] as const
