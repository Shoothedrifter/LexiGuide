# Wade: product requirements and evaluation

Version 1, 24 December 2026. For Cintia (edtech), Noodle (development) and Avi (business).
"Wade" and "Pip" are working names. Check trademarks before using them publicly.

## 1. The decision in one page

**What we build:** an after-school English reading coach for Hong Kong junior secondary students who find reading hard. It helps them find evidence and explain it, then slowly removes the help. Teachers see how the student got there.

**Our one-line pitch:** "Other tools help you read. Wade helps you need less help."

**Why this is the right gap:** the HKDSE does not allow screen readers in English Paper 1, and does not allow speech-to-text in language subjects ([HKEAA application guide](https://www.hkeaa.edu.hk/DocLibrary/Candidates/Special_Needs_Candidates/HKDSE_Application_Guide_2027_2028_HKDSE_Eng.pdf)). A student who only learns with those tools meets the exam without them. We found no competitor page that describes planned fading towards that exam. That is an absence in our search, not proof that nobody does it.

**Decisions made in this version**

| Question | Decision |
|---|---|
| Core user | F1 to F3. DSE is a bridge, not the main product |
| Speaking section | No. Keep "say your answer" and an optional two-minute read-along |
| Ranking | No individual ranking. Private rewards and one shared class goal |
| Mascot | Yes, 2D, quiet, appears when a student is stuck or finishes |
| Traditional Chinese | Toggle for interface and help now. Chinese reading module stays in the pitch as a later step |
| Open chat | No. Short guided steps instead |

**Date that matters:** the Techathon pitch deck is due 11 January 2027 at 23:59 ([key dates](https://www.hktechathon.com/en/site/keydates)). The four judging areas weigh 25% each: innovation, commercial, team and social impact ([awards page](https://www.hktechathon.com/en/site/awards)).

## 2. Honest evaluation

Scores are my judgement, not measured results.

| Viewpoint | Verdict | Score | What would raise it |
|---|---|---|---|
| Competition judge | Clear problem and a rare angle. Weak because nothing has been tested with a student yet | 6.5/10 | A 3-minute demo, 3 to 5 student tests and one teacher quote |
| Business expert | Schools have money for this, but established rivals are cheaper or already inside | 5.5/10 | One pilot school and a named budget line |
| Billionaire investor | Good mission, small first market. Not a venture case on Hong Kong dyslexia alone | 4/10 | Evidence that the method works for all struggling English readers |
| School leader | Will ask about privacy, teacher workload and overlap with existing platforms | 6/10 | One-page privacy sheet, no new marking, simple class setup |
| Teacher | The evidence and process view is useful. Another dashboard is not | 7/10 | Tell me what to teach tomorrow in 30 seconds |
| Student | Better than being told the answer? Only if it is short and not babyish | 6/10 | First useful help in under one minute |
| Parent | Wants proof of progress and safety, and may not read English well | 6/10 | A weekly summary in Chinese and one thing to do |

**The market arithmetic investors will do.** Avi's notes use 386 aided schools and a cap near HK$15,000 a year. That is at most HK$5.8 million a year if every one of them buys. So present Hong Kong as the proof market, and struggling English readers in general as the growth market. Do not claim a large Hong Kong market.

**Use the official student number.** Hong Kong has 16,160 secondary students with specific learning difficulties, out of 71,740 students with special educational needs ([LegCo paper, July 2026](https://www.legco.gov.hk/yr2026/cn/panels/ed/papers/ed20260703cb3-753-4-c.pdf)). The higher range in our documents should be replaced.

## 3. The main problems we were missing

1. **We never proved independence.** Good scores with help do not show learning. In one large maths trial, unrestricted AI raised practice scores by 48% but later scores without it fell by 17%. A hint-based tutor largely avoided the harm ([PNAS](https://www.pnas.org/doi/abs/10.1073/pnas.2422633122)). **Fix:** one unaided question every week, and report that number first.
2. **Our help conflicted with the exam.** **Fix:** four help levels ending in exam-ready mode.
3. **A photo-to-answer app is one tap away.** A tired student will use it. **Fix:** about 12 minutes, one-tap hints, no long reflection, and teacher credit for the process.
4. **Chinese text is not always easier.** In a mainland sample, difficulties in Chinese and English reading occurred together in about 36% of cases ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6874124/)). **Fix:** Chinese help must also be playable aloud in Cantonese. This is not in the prototype yet.
5. **Teachers were given data, not a decision.** **Fix:** open with "teach this next".
6. **Rivals are closer than our documents say.** See section 4. **Fix:** compete on evidence and fading, not on "first" or "only".
7. **The AI can be wrong about a student's reason.** **Fix:** after two tries, move on and send the answer to the teacher. Never lock a student.
8. **Text rights.** Textbook pages and past papers may be copyrighted. **Fix:** original or licensed texts in the library, and process a student's own homework only for that student. Take legal advice before launch.
9. **Adults may treat behaviour as a diagnosis.** A long pause can be thinking. **Fix:** show reasons and suggested questions, never a risk score.

### Contradictions in our documents, now settled

| Old position | New position |
|---|---|
| No gamification, but also rewards and games | Rewards for process. Games are optional practice |
| No definitions, but also translation | Word meaning is allowed. Answers are not |
| Speech plays automatically | Student starts it |
| Fixed 20 minutes and required reflection | About 12 minutes, one tap, can be skipped |
| OpenDyslexic font | A readable font with adjustable spacing |
| "No competitor", "proven", "gold standard" | Remove these claims |

## 4. Competitors

| Product | What it already does | What we should do |
|---|---|---|
| [Everway Read&Write](https://www.everway.com/products/read-and-write-education/) | Listening, dictation, prediction, picture dictionary, simplifying, vocabulary lists, translation, reading-aloud practice | Match only listening, word help and the word list. Differ with evidence, fading and local exam fit |
| [Microsoft Immersive Reader](https://support.microsoft.com/en-au/accessibility/word/use-immersive-reader-in-word) | Spacing, syllables, parts of speech, line focus, read aloud | Treat as the basic standard. It is free, so never sell these |
| [Dytective](https://www.changedyslexia.org/en) | 24 skills, 42,000 exercises, 15-minute sessions | Borrow short, adaptive word games. We do not claim its results |
| [HKU I-DID](https://lead.hku.hk/sc/article/2026/12/hku-faculty-of-education-team-develops-i-did-first-ai-powered-tool-patented-in-the-united-states-and-hong-kong-to-integrate-chinese-english-dyslexia-screening-with-personalised-learning-support/) | Chinese and English screening plus adaptive games, announced 15 December 2026 | Do not build screening. Ask for an interview or partnership |
| [RainbowSky](https://unwire.hk/2026/06/09/rainbowsky-sen-ai-big-data-learning-platform/software/) | HK$25 million funded platform for special needs, with AI questions, e-books and games | The closest local threat. Ask teachers whether they use it and what is missing |
| [CoRight AI](https://coxana.com/coright-ai-campus-edition-hong-kong) | DSE English across papers, with a teacher dashboard | Do not compete on essay marking |
| [HKEdCity STAR](https://www.edcity.hk/home/zh-hant/edmarket/edtech-solutions/star/) | More than 73,000 assessment items, P1 to S3 | Do not compete on question volume |

**Pricing pressure:** Read&Write lists US$18.30 per K-12 seat with a 150-seat minimum ([pricing](https://www.everway.com/pricing/)). That is about HK$21,400 a year for the smallest order, at HK$7.80 to the dollar. This is a US list price, so ask for a Hong Kong quote.

**School money to name in the pitch**

- Learning Support Grant: HK$16,016 or HK$64,064 per student, by support tier ([LegCo paper](https://www.legco.gov.hk/yr2026/cn/panels/ed/papers/ed20260703cb3-753-4-c.pdf)).
- 「智」啟學教: HK$500,000 per school, usable until 31 August 2028 ([government notice](https://www.info.gov.hk/gia/general/202512/16/P2025121600257.htm)). Confirm that a subscription like ours is eligible.

## 5. Functions, evidence and verdicts

Evidence strength: **Strong** means reviews or several studies. **Some** means a relevant study. **Weak** means mixed or indirect. None of this proves that Wade itself works.

| Function | Evidence | Verdict |
|---|---|---|
| Listen with highlighting | **Strong.** Average benefit d = .35 ([meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC5494021/)). Reading aloud brought dyslexic English learners to peers' level on hard texts ([study](https://eprints.lancs.ac.uk/id/eprint/90124/)) | Build. Off in exam-ready mode |
| Text spacing | **Some.** Wider spacing helped dyslexic children ([PNAS](https://www.pnas.org/doi/full/10.1073/pnas.1205566109)) | Build |
| Dyslexia font | **Weak.** No gain found for OpenDyslexic ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC5629233/)) | Drop |
| Page colour | **Weak** as treatment ([review](https://acrjournals.onlinelibrary.wiley.com/doi/full/10.1111/cxo.12676)) | Keep as comfort only |
| Tiered hints | **Strong.** Computer-based scaffolding g = .46 ([meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC5347356/)) | Build. This is the core |
| Fading help | **Some.** Helping beginners matters more than holding back help from stronger learners ([meta-analysis](https://www.sciencedirect.com/science/article/pii/S0959475225000660)) | Build, but fade slowly and reverse easily |
| Topic choice | **Weak.** Evidence is contested ([Shanahan](https://www.shanahanonliteracy.com/blog/should-kids-pick-their-own-reading-texts)) | Build for interest, not as a learning claim |
| Mascot | **Some.** Small benefit, and 2D (.38) did better than 3D (.11) ([meta-analysis](https://repub.eur.nl/pub/133141)) | Build in 2D |
| Rewards | **Some.** Raises motivation (g = .257), with minimal effect on competence ([meta-analysis](https://link.springer.com/article/10.1007/s11423-023-10337-7)) | Build small |
| Leaderboard | **Weak.** Can demotivate some learners ([study](https://www.mdpi.com/2073-431x/12/9/177)) | Drop. Use a shared class goal |
| Word review | **Some.** Retrieval practice helps, and the dyslexic typing disadvantage disappears when answers are spoken ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC11792773/)) | Build. Never require spelling |
| Chinese word meanings | **Strong.** Better than English-only glosses, g = .33 ([meta-analysis](https://journals.sagepub.com/doi/10.1177/1362168820981394)) | Build |
| Word parts game | **Some.** ([Review of morphology teaching](https://link.springer.com/doi/10.1007/s11881-010-0041-x)) | Build |
| Writing: plan, draft, revise | **Strong.** Strategy teaching has a large effect ([meta-analysis](https://link.springer.com/article/10.1007/s11145-022-10297-z)) | Build |
| Voice for writing | **Some**, small sample: helped 7 of 8 students write more ([study](https://www.tandfonline.com/doi/full/10.1080/17483107.2024.2351488)) | Build for drafting. Off for DSE practice |
| Reading check | **Some.** Choose-the-word passages are valid around Grade 7 ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC5803297/)) | Build. Our 5 items are only a placeholder |
| Speaking module | **Weak fit.** Repeated reading improves fluency, with little gain in comprehension ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8500173/)) | Do not build |

### Avi's requests

| Request | Decision |
|---|---|
| Photo upload | Yes, with name, class and mark covered first |
| PDF upload | Yes, same flow. Second release |
| Progress | Yes, shown as "needs less help" |
| Duolingo-like chat | Short guided steps, not open chat. Less typing and less off-topic risk |
| Cartoon animal | Yes: Pip, a black-faced spoonbill, a bird that winters in Hong Kong |
| Tap to translate with syllables | Yes |
| Teacher prototype | Yes, plus a parent view |

## 6. How each function works

### 6.1 Home
- Shows one task, with the reason it was chosen.
- Teacher work comes next, then photo upload, the week plan and six themes.
- A missed day moves the plan. There are no streaks.

### 6.2 Reading
1. Read alone or listen. Tap a word for syllables, Chinese, plain English and word parts.
2. See one question at a time.
3. Tap the sentence that answers it.
4. Say why, by voice or typing.
5. Finish, then optionally tap what helped.

**Hints, always in this order**

| Hint | What it gives |
|---|---|
| 1 | Key words in the question |
| 2 | Which paragraph |
| 3 | Two possible sentences |
| 4 | A worked example on a different text |

The app never shows the answer to the student's own question.

### 6.3 Help levels

| Level | Listening | Chinese | Sentence frame |
|---|---|---|---|
| 4 Full help | Yes | Yes | Yes |
| 3 Guided | Yes | Yes | Yes |
| 2 Light help | Yes | Yes | No |
| 1 Exam-ready | No | No | No |

In the prototype, levels 4 and 3 behave the same. In the build, level 4 should open the question in Chinese and offer hint 1 at once.

- **Offer less help:** two questions in a row with evidence found first time, at most one hint, and an accepted reason.
- **Offer more help:** three or more hints, or two wrong picks.
- **Student agrees first.** One level at a time. They can switch back.
- These numbers are starting points to tune in the pilot. They do not come from a study.

### 6.4 Pip when a student is stuck
- Trigger: no activity for longer than 45 seconds **and** longer than twice that student's own median. The prototype uses 20 seconds.
- Listening counts as activity.
- Two choices: "Show me a hint" or "I'm just thinking". The second keeps Pip away for 90 seconds.
- Repeated failure on one skill goes to the teacher. Research calls this wheel-spinning ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7334145/)).

### 6.5 Writing
- Choose type, topic, skill to improve and length.
- Suggested lengths: F1 80, F2 120, F3 150 words. These are our proposal and need a teacher's check. DSE Part A is about 200 words ([HKEAA framework](https://www.hkeaa.edu.hk/DocLibrary/HKDSE/Subject_Information/eng_lang/2027hkdse-e-elang.pdf)).
- Plan in four notes, then draft beside the plan.
- One tip at a time. The app never writes or rewrites a sentence.
- At DSE length, voice and spell-check switch off.

### 6.6 Words
- Looked-up words are saved automatically with their source.
- Cards, listen-and-choose, and a full list.
- Review after 1, 3, 7 and 21 days. A missed word returns the next day.

### 6.7 Games
- Word builder, spot the different one, and read-along.
- No timer, lives or public scores.

### 6.8 Rewards
- Feathers for rereading, explaining and trying less help. Never for speed or time spent.
- Badges describe an action. Outfits for Pip are cosmetic.
- One shared class goal, without names or amounts.
- Remove any reward that makes students rush or avoid hints they need.

### 6.9 Reports

| Reader | First thing shown | Also shown | Not shown |
|---|---|---|---|
| Student | Hints needed over time | Skills, badges | Comparison with others |
| Teacher | What to teach next | Who needs attention and why, student's own words, process log | Ranking, risk score |
| Parent | One plain summary | One Cantonese question to ask, data rights | Full activity log |

## 7. HKDSE bridge

**Is the exam different for students with special educational needs?** No. The papers and grading are the same. The arrangements can differ.

| Paper | Weight | Time | Main demand |
|---|---|---|---|
| 1 Reading | 20% | 1.5 hours | Part A, then B1 (highest result Level 4) or B2 |
| 2 Writing | 25% | 2 hours | About 200 words, then about 400 words |
| 3 Listening and integrated skills | 30% | About 2 hours | Listen, read and write |
| 4 Speaking | 10% | About 20 minutes | Discussion and individual response |
| School-based assessment | 15% | In school | |

Source: [HKEAA 2027 assessment framework](https://www.hkeaa.edu.hk/DocLibrary/HKDSE/Subject_Information/eng_lang/2027hkdse-e-elang.pdf).

| Support | Exam position |
|---|---|
| Extra time | Usually 25% if approved |
| Screen reader | Not allowed in Paper 1 or the Paper 3 data file |
| Speech-to-text | Not allowed in language subjects |
| Word processor | Possible, without spelling, grammar or prediction help |

Source: [HKEAA application guide](https://www.hkeaa.edu.hk/DocLibrary/Candidates/Special_Needs_Candidates/HKDSE_Application_Guide_2027_2028_HKDSE_Eng.pdf). It also considers the support a student already receives at school, so the app tells families to start early.

## 8. Personalisation

**What we record**

| Event | Fields |
|---|---|
| Answer | question, skill, chosen sentence, tries, correct |
| Hint | question, hint number |
| Reason | text, voice or typed, accepted or sent to teacher |
| Pause | question, seconds, what the student chose |
| Word | word, source, review results |
| Listening | paragraph, speed |
| Level change | from, to, who chose |

**What each signal changes**

| Signal | Change |
|---|---|
| Weakest skill over the last 3 texts | Skill of the next task |
| Evidence first time | Text length and difficulty |
| Words forgotten | Review date |
| Usual finish time | Session length |
| Theme choices | Topic only |

Say less until there is enough data. Show no trend before three texts, and no habit before two weeks. Every recommendation shows its reason, and a teacher can override it.

**Reading check:** the full version should use 3 short passages and about 10 minutes. Teachers must check it before use. It sets a starting point and does not diagnose.

## 9. Traditional Chinese

**Do both, at different depths.**
- **In the prototype now:** a 繁中 button that changes instructions, hints, teacher and parent pages. The English passage stays English.
- **In the pitch only:** Chinese reading as a later module.

Reading Chinese uses different skills, texts and exam papers. A translated copy of this app would be a weak product. HKU's tool already covers both languages, so a half-finished Chinese module would also invite an unhelpful comparison.

## 10. Privacy and safety

- Cover name, class and mark on the device before upload. Delete the photo once text is extracted.
- Do not keep voice recordings.
- Do not store a diagnosis. Use a student code, not a full name.
- Sign terms with the AI provider that exclude training on student data.
- Parents can request a copy or deletion.
- Follow the [Privacy Commissioner's AI guidance](https://www.pcpd.org.hk/english/artificial_intelligence/index.html).
- Get school and parent consent before any student test. Use invented data in demos.

These are requirements. The prototype shows them but does not implement them.

## 11. Build plan for Noodle

| Priority | Build | Use AI? |
|---|---|---|
| **Must, for the pitch** | Reading loop, four hints, help levels, stuck prompt, live teacher report, language toggle | Prepared answers. Reliable on stage |
| **Should, for a pilot** | Accounts, saved data, 12 checked texts, word review, teacher assignment, Cantonese audio | AI judges reasons only |
| **Could** | Photo and PDF upload, writing tips by AI, parent page | Yes, with checks |
| **Later** | Chinese reading, school login, more games | |
| **Not planned** | Screening, open chat, speaking module, ranking, essay scoring | |

**AI rules**
- Prepare hints and accepted evidence for every library text, checked by a person.
- Give the AI the passage, question, evidence and reason only. No student name.
- Require a fixed output: accepted, needs one more step, or unsure.
- "Unsure" goes to the teacher.
- Test with at least 50 real-style student reasons before any pilot, including poor spelling and mixed Chinese and English.

**Acceptance checks**
1. A student reaches the first question in under one minute.
2. No route reveals the correct sentence before the student chooses it.
3. Two unmatched reasons never block progress.
4. Exam-ready mode turns off listening, Chinese and sentence frames together.
5. A hint appears in the teacher log within one second.
6. Pip never appears during listening.
7. Upload is disabled while any private field is visible.
8. All main actions work by keyboard and at 375 pixels wide.
9. Switching language keeps the student's place and answer.

## 12. How we will know it works

**Main measure:** share of unaided questions answered with correct evidence, at the start and after six weeks.

| Also measure | Starting target |
|---|---|
| Hints per text | Down 25%, with unaided accuracy steady or better |
| Sessions finished | 70% |
| Teacher time to choose a next step | Under 30 seconds |
| Students who would choose it over an answer app | More than half |

Targets are proposals. **Stop or rethink** if hints fall while unaided accuracy also falls, or if teachers do not open the report by week two.

## 13. Next 18 days

| Dates | Cintia | Noodle | Avi |
|---|---|---|---|
| 24 to 28 Dec | Contact HKU team and teachers. Check hints and lengths | Review prototype and choose the build stack | Confirm grant eligibility and local prices |
| 29 Dec to 2 Jan | Test with 3 to 5 students, with consent | Build the reading loop and report | Rebuild market slide |
| 3 to 7 Jan | Fix confusing wording | Fix test problems, record backup video | Finish deck and find one possible pilot school |
| 8 to 10 Jan | Rehearse | Freeze features | Rehearse questions |
| 11 Jan | Submit early in the day | | |

**15-minute interview**
1. Tell me about the last student who got stuck on English reading homework. What happened?
2. What do you see today, the answer or the process?
3. Which tools does your school already pay for? What do students stop using?
4. Show the evidence step. Would you trust this report? What is missing?
5. When should help be removed?
6. Who would approve this, and from which budget?

**Three-minute demo**
1. Open the task. Say the exam problem in one sentence.
2. Pick a wrong sentence. Show that Wade points but does not answer.
3. Take a hint, find the evidence and say why.
4. Do the next question alone. Accept less help.
5. Switch to Teacher. The same actions are already there.
6. Switch to 繁中. End with "Wade helps you need less help."

## 14. What is real in the prototype

| Works | Simulated |
|---|---|
| Evidence picking, hints, help levels, stuck prompt | AI. All checks use simple rules |
| Browser reading voice and text settings | Voice input adds sample text. The microphone is off |
| Live teacher log from your own actions | Other students, habits, skill trends and parent data |
| Word saving, cards, quiz, two games | Photo reading. The worksheet is a sample |
| English and Traditional Chinese interface | Accounts and storage. Refreshing resets it |

One full text is included. Other titles are samples. The Chinese wording and the original story need a teacher's check.

**Still unknown:** whether students like it, whether it improves reading, whether schools will pay, and whether 45 seconds is the right pause. The old design document and Noodle's existing prototype were not among the files I received, so this version does not reuse them.
