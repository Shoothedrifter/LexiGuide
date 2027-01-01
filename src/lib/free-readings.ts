// Original independent reading for the personal bookshelf only. These are
// never pack IDs and cannot be selected by the class or measurement APIs.
type Story = {
  id: string; title: string; grade: string; topic: string; genre: string
  description: string; descriptionZh: string
  paragraphs: string[]; ask: string; choices: [string, string, string]; answer: number; clue: number
}
const stories: Story[] = [
  {
    id: 'lantern', title: 'The Last Lantern', grade: 'F1', topic: 'friendship', genre: 'story',
    description: 'Two friends have one paper light left and a whole street to decorate.',
    descriptionZh: '兩個朋友只剩下一盞紙燈籠，該把它掛在哪裏？',
    paragraphs: [
      'The street was full of green and red lanterns. Jo held up the last one. “On the big tree?” she asked. “Everyone will see it there.”',
      'Sam looked down the lane. At the far end, two visitors walked straight past the narrow door to the festival hall. They turned round and checked their map.',
      'The pair hung the yellow lantern by the steps instead. Now, when anyone asked where the hall was, Jo just pointed to the little pool of light.',
    ], ask: 'Why did the pair leave a lantern by the steps?', choices: ['To light up the tree', 'To guide people to the door', 'To dry the paper'], answer: 1, clue: 2,
  },
  {
    id: 'chairs', title: 'A Seat for Two', grade: 'F2', topic: 'friendship', genre: 'diary',
    description: 'I used to know exactly where to sit on the morning bus.', descriptionZh: '我每天乘巴士都有固定的座位，直至今天。',
    paragraphs: [
      'Monday. My favourite place on the bus is the single seat behind the driver. You can see the road turn and the shops wake up. This morning it was empty.',
      'I walked past it. Kiu was getting on at the next stop. It was his first day on the route, and he had asked me to show him the old cinema.',
      'By the time Kiu sat down beside me, someone else had taken my usual spot. From upstairs we could see the painted letters above the cinema doors. I had never noticed them before.',
    ], ask: 'Why did the writer pass the empty seat?', choices: ['It was broken', 'The driver asked', 'Kiu would need a seat beside the writer'], answer: 2, clue: 1,
  },
  {
    id: 'garden-gate', title: 'A Gap in the Fence', grade: 'F1', topic: 'gardening', genre: 'notice',
    description: 'The garden club has a small request for visitors.', descriptionZh: '校園園藝小組給訪客的一個小提醒。',
    paragraphs: [
      'Garden club notice · Friday',
      'Please leave the small gap under the wooden fence open. A family of frogs uses it to travel between the pond and the wet leaves behind the shed.',
      'You can help by keeping bags and plant pots on the stone shelf. If you see a frog on the path, stop and give it time to cross. Tell a club member if the gap is blocked.',
    ], ask: 'Where should bags go?', choices: ['On the stone shelf', 'Under the fence', 'Beside the pond'], answer: 0, clue: 2,
  },
  {
    id: 'shadow', title: 'The Moving Playground', grade: 'F3', topic: 'gardening', genre: 'report',
    description: 'A class maps the coolest corners of the school grounds.', descriptionZh: '學生記錄操場的陰影，找出適合休息的地方。',
    paragraphs: [
      'When the school received two new benches, the gardening club was asked where to put them. Most pupils pointed to the wall near the gate. At morning assembly that corner was always in shade.',
      'Instead of choosing straight away, the club traced the shadows on a map every hour for a week. By lunchtime, when pupils would actually use the benches, the wall was in full sun. The shade had moved towards the herb garden.',
      'The benches now face a row of mint plants. The maps are on display in the library, together with a question for next term. Will the same spot work in winter?',
    ], ask: 'Which evidence changed the plan?', choices: ['The price of the benches', 'The position of the shade at lunch', 'The smell of mint'], answer: 1, clue: 1,
  },
  {
    id: 'pier', title: 'The Blue Flag', grade: 'F1', topic: 'travel', genre: 'notice',
    description: 'Read a change of plan for a harbour walk.', descriptionZh: '海濱步行活動的集合地點有變。', paragraphs: [
      'Saturday harbour walk · Meeting point update',
      'The ticket office at the pier is closed for painting. Meet your guide under the blue flag beside the clock tower at nine. The guide will have your ferry tickets.',
      'We will catch the usual boat and return before lunch. Please bring a water bottle. You can leave your heavy bags in the lockers near the tower.',
    ], ask: 'What has changed?', choices: ['The boat', 'The ticket price', 'The meeting place'], answer: 2, clue: 1,
  },
  {
    id: 'window', title: 'The Other Window', grade: 'F2', topic: 'travel', genre: 'story',
    description: 'An unexpected view turns a long ride into a guessing game.', descriptionZh: '一次長途車程，變成了猜謎遊戲。',
    paragraphs: [
      'On the train to the sea, Lia sat on the wrong side. All she could see was a grey wall. Across the aisle, her brother kept calling out the names of boats.',
      'Then a little orange shape raced along the wall. It had a pointed nose and a tail that danced. “A kite!” Lia said. Her brother checked the sky through his window and nodded.',
      'For the rest of the ride he kept quiet. He wanted to see how much Lia could guess from the shadows alone.',
    ], ask: 'How could Lia tell there was a kite?', choices: ['She saw its moving shadow', 'Her brother named it', 'She opened the window'], answer: 0, clue: 1,
  },
  {
    id: 'pears', title: 'One Odd Pear', grade: 'F1', topic: 'market', genre: 'story',
    description: 'Who would buy the fruit with the bent top?', descriptionZh: '誰會買走那個頂部歪了的梨？',
    paragraphs: [
      'There were six smooth pears in a row and one with a long, bent top. All morning people chose the smooth ones. By four, only the bent pear was left.',
      'A girl carrying a sketchbook stopped. She turned the pear gently in her hands. “It looks like a bird looking over its shoulder,” she said.',
      'She bought it and drew it from three sides. Then she ate her model on the way home.',
    ], ask: 'What made the pear special to the girl?', choices: ['It was very large', 'Its shape suggested a bird', 'It was the cheapest'], answer: 1, clue: 1,
  },
  {
    id: 'crate', title: 'The Crate Comes Back', grade: 'F3', topic: 'market', genre: 'feature',
    description: 'Follow one folding box on its trip from stall to farm.', descriptionZh: '跟着摺疊箱，看看它如何從街市回到農場。',
    paragraphs: [
      'At six in the morning, a green crate filled with tomatoes arrives at a market stall. By ten, the tomatoes are on display and the empty crate is taking up space. What happens next?',
      'A worker folds the sides flat, leaving a shape no thicker than a book. A dozen empty crates can now travel in the space that three open ones would need. The delivery van collects them on its way back from the market.',
      'At the farm, the boxes are washed and checked for damage. The next morning, the same green crate may be on its way to a different stall with a different crop.',
    ], ask: 'Why are the sides folded?', choices: ['To protect the tomatoes', 'To show the colour', 'To fit more empty crates in the van'], answer: 2, clue: 1,
  },
  {
    id: 'rhythm', title: 'A Beat in the Rain', grade: 'F2', topic: 'music', genre: 'diary',
    description: 'The outdoor concert was cancelled. The music carried on.', descriptionZh: '露天音樂會取消了，音樂卻沒有停下。',
    paragraphs: [
      'Friday evening. We packed up the drums as soon as the first drops fell. Everyone ran under the metal roof of the bus stop. I was too disappointed to speak.',
      'Then I heard two quick taps and a long one. Rain was falling from a broken pipe onto an empty bucket. I copied the sound on my knees. Ada added a soft beat with her shoes.',
      'When the bus arrived, three people in the queue were tapping along. We had found our audience after all.',
    ], ask: 'What started the new rhythm?', choices: ['Water landing on a bucket', 'The bus engine', 'A drum on the stage'], answer: 0, clue: 1,
  },
  {
    id: 'quiet-seat', title: 'The Quietest Seat', grade: 'F3', topic: 'music', genre: 'report',
    description: 'The school band investigates a surprising gap in the sound.', descriptionZh: '管樂團嘗試找出為何有些座位聽不清楚旋律。',
    paragraphs: [
      'During rehearsal, the flute sounded clear on stage. At the back of the hall, however, listeners could barely hear the tune. The conductor asked the players to try again without playing any louder.',
      'Six pupils sat in different rows and marked on a plan where the tune became hard to hear. All their marks were behind a tall display board. The band moved the board against a side wall and repeated the tune at the same volume.',
      'This time the pupils in the last row could hum the melody. The board was left in its new position for the concert.',
    ], ask: 'Why did the band keep the volume the same?', choices: ['To finish early', 'To test the effect of moving the board', 'To silence the audience'], answer: 1, clue: 1,
  },
  {
    id: 'dusk', title: 'After the Lights Go Out', grade: 'F2', topic: 'wildlife', genre: 'feature',
    description: 'A quiet minute reveals a second world above the park.', descriptionZh: '公園安靜下來，頭頂卻熱鬧起來。',
    paragraphs: [
      'For a few minutes after sunset, the sky above the park looks empty. Then small shapes appear between the trees. They turn so quickly that it is hard to follow a single one.',
      'The shapes are bats hunting for insects. Some use tiny calls and listen for the sounds that bounce back. This helps them find a meal in the dark.',
      'If you watch from the path, leave your torch in your bag. Let your eyes get used to the fading light and look just above the trees.',
    ], ask: 'How do the bats in the passage find insects?', choices: ['They follow a torch', 'They look for bright leaves', 'They listen for returning sounds'], answer: 2, clue: 1,
  },
]

export const freeReadings = stories.map(story => {
  const reader = '#read/free/' + story.id
  const words = story.paragraphs.join(' ').trim().split(/\s+/).length
  return { ...story, reader, preview: reader + '/preview', words }
})
export type FreeReading = typeof freeReadings[number]
