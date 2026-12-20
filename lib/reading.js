// The passages for the reading speed test, and working out a speed from one. Each question's answer is
// its index in "options".
export const PASSAGES = [
  {
    title: 'The keeper of the tide tables',
    text: [
      'For nearly thirty years a retired schoolteacher named Marta Quill kept the tide tables for a small harbour on the south coast. The official predictions came from a port some forty kilometres away, and the local fishers had long known they were wrong. High water often arrived twenty minutes early, and on windy days the gap could stretch to an hour.',
      'Quill began by nailing a wooden ruler to a pylon beside the jetty. Each morning and evening she walked down, read the water level and wrote it in a school exercise book. At first she meant to do it for a single winter, to settle an argument with her neighbour about whether his boat had really been stranded by a freak tide. The winter ended, the argument was forgotten, and she kept going.',
      'After five years she had enough readings to see a pattern. The harbour was shaped like a bottle, with a narrow mouth and a wide, shallow basin behind it. A strong westerly pushed water through the mouth and trapped it inside, so the tide stayed high long after the open sea had begun to fall. An easterly did the opposite and drained the basin early.',
      'She turned this into a simple card that fishers could keep in their wheelhouses. It listed the official time, then told them how many minutes to add or subtract according to the wind. The card was not elegant, and a visiting engineer once called it crude. It was also right far more often than anything else available.',
      'When a survey team installed electronic gauges a decade later, they expected to replace her records. Instead they used the exercise books to check their new instruments, because no other continuous account of the harbour existed. One gauge had been fixed at the wrong height, and her figures exposed the error within a week.',
      'Quill never described the work as science. She said she had simply been curious, and that looking at the same thing every day will eventually teach you something about it.',
    ],
    questions: [
      { ask: 'Why did she first start taking readings?', options: ['The council asked her to', 'To settle an argument with a neighbour', 'For a school science lesson'], answer: 1 },
      { ask: 'What did a strong westerly do to the harbour?', options: ['Kept the water high for longer', 'Drained the basin early', 'Made no difference'], answer: 0 },
      { ask: 'What did her records reveal about the new gauges?', options: ['They were more expensive than needed', 'One stopped working in the cold', 'One was fixed at the wrong height'], answer: 2 },
    ],
  },
  {
    title: 'A library that lends seeds',
    text: [
      'In a corner of a suburban library, between the large print shelves and the photocopier, stands an old card catalogue. Its narrow drawers no longer hold cards. They hold paper envelopes of seeds, each labelled by hand with the name of a plant, the month it was harvested and the street where it grew.',
      'The idea is straightforward. Anyone may take an envelope without paying or signing anything. In return, borrowers are asked to let at least one plant from each batch run to seed, then bring some back at the end of the season. Nobody is fined for failing to do so, and the volunteers who run the drawers say that about one borrower in four returns something.',
      'That sounds like a poor rate, yet the collection has grown every year. A single lettuce left to flower can produce thousands of seeds, so one generous gardener easily makes up for dozens who forget. The drawers now hold more than two hundred varieties, compared with thirty when they opened.',
      'The more interesting change has been in the plants themselves. Seed bought from a catalogue is usually bred to perform reasonably well across a whole continent. Seed saved in one neighbourhood, year after year, comes from whatever survived that neighbourhood: its hot north winds, its heavy clay and its late frosts. Gradually the survivors become better suited to the place. One volunteer points to a tomato that now ripens almost three weeks earlier than the packet it descended from.',
      'There are limits. Some crops, pumpkins especially, cross freely with their relatives and can produce strange and bitter fruit. The library therefore asks people not to return pumpkin seed unless they have pollinated the flowers by hand.',
      'The volunteers insist the seeds are only part of the point. People who come in for a packet of beans often stay to ask a question, and someone at the next table usually knows the answer.',
    ],
    questions: [
      { ask: 'What are borrowers asked to do?', options: ['Pay a small yearly fee', 'Bring back some seed at the end of the season', 'Volunteer at the library'], answer: 1 },
      { ask: 'Why does the collection grow when few people return seed?', options: ['One plant can produce thousands of seeds', 'A company donates stock', 'Volunteers buy more each year'], answer: 0 },
      { ask: 'Which crop needs special care before seed is returned?', options: ['Lettuce', 'Tomatoes', 'Pumpkins'], answer: 2 },
    ],
  },
];

export const wordCount = (passage) => passage.text.join(' ').split(/\s+/).length;

// What a finished test shows: a speed, or why there isn't one.
export function grade(form) {
  const passage = PASSAGES[Number(form.passage)];
  const seconds = Number(form.seconds);
  if (!passage || !(seconds > 0)) return { problem: 'That test was incomplete. Try it again.' };
  const correct = passage.questions.filter((q, i) => form[`q${i}`] === String(q.answer)).length;
  const wpm = Math.round(wordCount(passage) / seconds * 60);
  if (correct < 2) return { problem: `You got ${correct} of 3 questions right, so your speed wasn't changed. Read at the pace you'd normally use to take things in.` };
  if (wpm < 50 || wpm > 1200) return { problem: `That came out at ${wpm} words per minute, which doesn't look like a normal read, so your speed wasn't changed.` };
  return { wpm, correct };
}
