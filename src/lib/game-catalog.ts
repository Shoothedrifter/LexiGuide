// These original English practice cards have no assessment links or timing data.
export type MissedWord = { contentVersion: string; word: string; sentence: string; meaning: string }
export type GameStep = {
  kind: 'choose' | 'arrange' | 'spell' | 'clue'
  source: string
  prompt: string
  options?: string[]
  answer: string
  feedback: string
}
export type Game = {
  id: string
  name: [string, string]
  purpose: [string, string]
  steps: [GameStep, GameStep]
}

function choose(source: string, prompt: string, options: string[], answer: string, feedback: string): GameStep {
  return { kind: 'choose', source, prompt, options, answer, feedback }
}
function arrange(source: string, prompt: string, options: string[], parts: string[], feedback: string): GameStep {
  return { kind: 'arrange', source, prompt, options, answer: parts.join('|'), feedback }
}

const sample: MissedWord = { contentVersion: '1', word: 'lantern',
  meaning: 'A light inside a protective case, often carried by hand.',
  sentence: 'Ben held a lantern to see the steps in the dark.' }

function revisit({ word, meaning, sentence }: MissedWord): [GameStep, GameStep] {
  // Teacher editions accept English words with apostrophes and hyphens only.
  const safe = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const gap = sentence.replace(new RegExp('\\b' + safe + '\\b', 'ig'), '____')
  const others = ['wrist', 'postcard', 'fog', 'guitar', 'calendar'].filter(w => w !== word.toLowerCase())
  return [
    choose(meaning, 'Which word matches the meaning?', [others[0], word, others[1]], word,
      'Read the definition beside the word. Which detail helps you remember it?'),
    choose(gap, 'Which word was in the original sentence?', [others[2], others[3], word], word,
      'Compare the words around the gap with the meaning from the first step.'),
  ]
}

export const groups: { title: [string, string]; games: Game[] }[] = [
  { title: ['Meet the words', '認識單詞'], games: [
    { id: 'meaning', name: ['Meaning match', '配對詞義'], purpose: ['Use a sentence to find a meaning.', '從句子辨認詞義。'],
      steps: [
        choose('A storm rolled in. We waited under the roof of a bus stop until the rain passed.',
          'Which word names a place that protects you from bad weather?', ['journey', 'shelter', 'signal'], 'shelter',
          'The roof kept the rain off the travellers. Look for the word that names that protection.'),
        choose('The pool reaches only to my ankles, even in the middle.',
          'Which adjective means “not deep”?', ['shallow', 'narrow', 'smooth'], 'shallow',
          'Ankle height is a clue about depth. Width and texture are different features.'),
      ] },
    { id: 'missed', name: ['Second look', '再看錯詞'], purpose: ['Revisit a word from your own cards.', '重溫個人詞卡的錯詞。'],
      steps: revisit(sample) },
    { id: 'spelling', name: ['Spelling desk', '拼寫練習'], purpose: ['Complete a word from a definition.', '按提示拼出單詞。'],
      steps: [
        { kind: 'spell', source: 'Our path crosses a river on a wooden b _ _ _ _ e.',
          prompt: 'Type the six-letter word for a structure that crosses water.', answer: 'bridge',
          feedback: 'Listen for the sound at the end of “edge”. The word ends in the same three letters.' },
        { kind: 'spell', source: 'We took a boat to an i _ _ _ _ d surrounded by the sea.',
          prompt: 'Type the six-letter word for land with water on every side.', answer: 'island',
          feedback: 'The first vowel is followed by a silent s. The last four letters also describe dry ground.' },
      ] },
  ] },
  { title: ['Build a sentence', '從詞到句'], games: [
    { id: 'syllables', name: ['Syllable steps', '音節小徑'], purpose: ['Put the beats of a word in order.', '按順序拼合音節。'],
      steps: [
        arrange('We spread a blanket and ate lunch outside.', 'Build the two-beat word for this meal.',
          ['nic', 'pic'], ['pic', 'nic'], 'Clap once for each beat. The first beat begins with p.'),
        arrange('This soft red fruit grows on a vine and often goes in a salad.', 'Build the three-beat word.',
          ['ma', 'to', 'to'], ['to', 'ma', 'to'], 'The first and last beats have the same spelling. Stress the middle beat.'),
      ] },
    { id: 'formation', name: ['Word workshop', '構詞工房'], purpose: ['Change a root with a prefix or suffix.', '用前綴或後綴改變詞義。'],
      steps: [
        arrange('My bag is full. I need to take everything out.', 'Build a verb that reverses the action of packing.',
          ['pack', 'un'], ['un', 'pack'], 'A prefix comes before a root. Here it reverses the action.'),
        arrange('Mina looked both ways before crossing the road.', 'Build an adjective meaning “taking care”.',
          ['ful', 'care'], ['care', 'ful'], 'The adjective ends in a suffix with just one l.'),
      ] },
    { id: 'speech', name: ['Parts of speech', '詞性偵探'], purpose: ['Spot how a word works in context.', '看同一個詞在句中的作用。'],
      steps: [
        choose('I watch the boats from my window.', 'What job does “watch” do here?', ['Noun', 'Verb', 'Adjective'], 'Verb',
          'Try replacing “watch” with “see”. Ask whether it describes an action or names a thing.'),
        choose('My watch stopped at noon.', 'What job does “watch” do now?', ['Verb', 'Adverb', 'Noun'], 'Noun',
          'The word after “my” names something that belongs to the speaker.'),
      ] },
    { id: 'order', name: ['Sentence shuffle', '句子重組'], purpose: ['Build a clear English sentence.', '排列完整的英文句子。'],
      steps: [
        arrange('A boat is due to leave at midday.', 'Start with the subject and end with the time.',
          ['at noon.', 'leaves', 'The ferry'], ['The ferry', 'leaves', 'at noon.'],
          'Who or what moves? Put that first, then the action, then the time.'),
        arrange('Our group picked a path marked in blue.', 'Arrange the subject, verb and object.',
          ['chose', 'the blue trail.', 'We'], ['We', 'chose', 'the blue trail.'],
          'The object tells us what the group picked. Keep the words naming the trail together.'),
      ] },
    { id: 'prepositions', name: ['Preposition path', '介詞尋路'], purpose: ['Describe where things are.', '用介詞描述位置。'],
      steps: [
        choose('A cat is on the floor. A chair seat is directly above its head.', 'The cat is ____ the chair.',
          ['on', 'under', 'beside'], 'under', 'Picture the seat higher than the cat. Which word places the cat below it?'),
        choose('At the counter, the red cup has a blue cup on its left and a green cup on its right.',
          'The red cup is ____ the other two.', ['behind', 'above', 'between'], 'between',
          'Two objects mark the sides of the space the red cup occupies.'),
      ] },
  ] },
  { title: ['Read for clues', '找出線索'], games: [
    { id: 'evidence', name: ['Evidence hunt', '尋找證據'], purpose: ['Choose evidence for an inference.', '為推論選擇證據。'],
      steps: [
        choose('The grass is wet. The clock shows eight. A bird sits on the gate.',
          'Which observation supports the idea that it may have rained overnight?',
          ['The clock shows eight.', 'The grass is wet.', 'A bird sits on the gate.'], 'The grass is wet.',
          'Look for a possible effect of rain. Dew could explain it too, so the clue is evidence, not proof.'),
        choose('The hallway is empty. A warm light shines under the door. My bag is heavy.',
          'Which detail suggests someone may still be working inside?',
          ['My bag is heavy.', 'The hallway is empty.', 'A warm light shines under the door.'],
          'A warm light shines under the door.', 'Look for a sign of activity inside the room. An empty hallway tells us less about the room.'),
      ] },
    { id: 'notice', name: ['Notice board', '讀通告'], purpose: ['Find a changed place or date.', '辨認地點和日期的改動。'],
      steps: [
        choose('DRAMA CLUB · Today only, the hall is closed. Rehearse in Room 4. Leave your coat in Room 2.',
          'Where will you practise today?', ['The hall', 'Room 2', 'Room 4'], 'Room 4',
          'Match the question to “rehearse”. The notice gives another place just for coats.'),
        choose('BOOK SWAP · Bring a book by Thursday. Choose a new one on Friday. The display closes on Monday.',
          'What is the last day to bring a book?', ['Thursday', 'Friday', 'Monday'], 'Thursday',
          '“By” includes the deadline. Look for the date paired with bringing a book.'),
      ] },
    { id: 'clues', name: ['Make a clue', '自編線索'], purpose: ['Write two private riddles.', '寫兩個私人謎語。'],
      steps: [
        { kind: 'clue', source: 'Secret word · umbrella', prompt: 'Describe what it does in wet weather. Keep the word secret.',
          answer: 'umbrella', feedback: 'Could someone guess it from its shape or how you use it? Check that the secret word is hidden.' },
        { kind: 'clue', source: 'Secret word · book', prompt: 'Describe one part of it and one thing you do with it.',
          answer: 'book', feedback: 'Underline the detail that narrows down the object. Could the same clue fit a newspaper?' },
      ] },
  ] },
]

export const games = groups.flatMap(group => group.games)
export function stepsFor(game: Game, card?: MissedWord) {
  return game.id === 'missed' && card ? revisit(card) : game.steps
}
